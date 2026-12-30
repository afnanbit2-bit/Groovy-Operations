/* Store stock core: the decisions behind every change of Store stock. The ONE place these rules live.
   Pure: no page, no database, no clock unless passed in. js/store.js and js/store-accounts.js do the reads and writes and ask this file what to do.
   Prefix: ss. Rules: a stock change is a DELTA applied to the item as it is NOW (never a copy a screen held), it carries a key that is the
   same on a retry (so it lands once), and a screen that is out of date is refused. Notes: docs/claude/store-accounts.md, "Store stock core". */
const SS_TOL=1e-6;
const ssNum=v=>Math.round((parseFloat(v)||0)*1e6)/1e6;
// A short, stable hash of any text (two 32-bit halves, base 36). Not secret, only a name.
function ssHash(text){
  let a=0xdeadbeef,b=0x41c6ce57;const s=String(text);
  for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677);}
  a=Math.imul(a^(a>>>16),2246822507)^Math.imul(b^(b>>>13),3266489909);
  b=Math.imul(b^(b>>>16),2246822507)^Math.imul(a^(a>>>13),3266489909);
  return (4294967296*(2097151&b)+(a>>>0)).toString(36);
}
// A name safe as a document id: letters, digits, dash, underscore. A name that had to change gets a hash so two codes never meet.
function ssSafe(s){const t=String(s==null?'':s),c=t.replace(/[^A-Za-z0-9_-]/g,'_');return c===t?c:c+'_'+ssHash(t);}
// The key of one user action. The same action with the same attempt number gives the same key.
function ssOpKey(kind,parts){return ssSafe(kind)+'-'+ssHash(JSON.stringify(parts==null?null:parts));}
// The last press of this very action has no answer yet: the next press is a retry of it, not a second receipt.
const ssAttemptOpen=(book,intent)=>!!book[ssHash(JSON.stringify(intent))];
// The id of the n-th movement of an action: a retry writes the same ids, so a second write finds the first.
const ssMoveId=(opKey,i)=>opKey+'-'+(i||0);
// The id of the log row a Store Accounts purchase posts for one item: the n-th row of that purchase and item. Two devices that both
// read the log as it was plan the SAME id, so the second finds the first instead of posting the same goods twice.
const ssAcctRowId=(entryId,code,n)=>'acct-'+ssSafe(entryId)+'-'+ssSafe(code)+'-'+(n||0);
// "Issue against PO" gives a PO's trims out ONCE: the key has no attempt number, so a second press, a reload or another person finds it.
const ssPoIssueKey=poId=>'poiss-'+ssSafe(poId);

// What a screen remembers between a failed save and the next press, so the press after an unclear failure is the SAME action.
// `book` is a plain object the caller keeps; `intent` is what the person asked for; `rand` gives a fresh number (injected for tests).
function ssAttempt(book,intent,rand){
  const k=ssHash(JSON.stringify(intent));
  if(!book[k])book[k]=(rand||(()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8)))();
  return k+'.'+book[k];
}
const ssAttemptDone=(book,intent)=>{delete book[ssHash(JSON.stringify(intent))];};

// Is this item still the thing the screen showed? A screen that says "add 100 pcs" must not add them to a different item.
// {ok:true} or {ok:false, why}. `screen` and `live` are items; `live` may be missing.
function ssStaleItem(screen,live){
  const code=screen&&screen.code||'';
  if(!live)return{ok:false,why:code+' was changed or removed meanwhile. Open the Store again. Nothing was saved.'};
  if(!!live.sizeSpecific!==!!(screen&&screen.sizeSpecific))return{ok:false,why:code+' was changed or removed meanwhile. Open the Store again. Nothing was saved.'};
  if(screen&&screen.unit&&live.unit&&screen.unit!==live.unit)return{ok:false,why:code+' is now counted in '+live.unit+', not '+screen.unit+'. Open the Store again. Nothing was saved.'};
  return{ok:true};
}
// Did what a PO needs change since the screen worked it out? Both are lists of {itemCode, required}. Gives the codes that differ.
function ssStaleNeed(screenLines,liveLines){
  const live={};(liveLines||[]).forEach(l=>{live[l.itemCode]=l.required;});
  return (screenLines||[]).filter(l=>live[l.itemCode]!==l.required).map(l=>l.itemCode);
}

// Apply a change to an item as it is NOW. `delta` is a number (a flat item) or {size:number} (a sized item); positive receives, negative issues.
// opts.clampZero: a take-back bigger than what is there takes only what is there (Store Accounts corrections); otherwise it is refused.
// Gives {ok, item (a new object), applied (what really moved, same shape as delta), short (what was asked and not done)} or {ok:false, why}.
function ssApplyDelta(item,delta,opts){
  opts=opts||{};
  if(!item)return{ok:false,why:'no item'};
  if(item.sizeSpecific){
    if(!delta||typeof delta!=='object')return{ok:false,why:item.code+' is kept by size'};
    const sizes={...(item.sizes||{})},applied={},short={};
    for(const [z,d0] of Object.entries(delta)){
      const d=ssNum(d0),have=ssNum(sizes[z]);if(!d)continue;
      let a=d;
      if(have+d<-SS_TOL){if(!opts.clampZero)return{ok:false,why:item.code+' '+z+' has only '+have+' left now. Nothing was saved.'};a=ssNum(-have);short[z]=ssNum(d-a);}
      sizes[z]=ssNum(have+a);applied[z]=a;
    }
    return{ok:true,item:{...item,sizes},applied,short};
  }
  if(typeof delta!=='number')return{ok:false,why:item.code+' is not kept by size'};
  const d=ssNum(delta),have=ssNum(item.balance);let a=d,short=0;
  if(have+d<-SS_TOL){if(!opts.clampZero)return{ok:false,why:item.code+' has only '+have+' left now. Nothing was saved.'};a=ssNum(-have);short=ssNum(d-a);}
  return{ok:true,item:{...item,balance:ssNum(have+a)},applied:a,short};
}

// The same goods typed twice: into Receive AND into an Accounts purchase, or twice into the same one (a reload). `rows` are log rows of type
// received, `cand` is the receipt about to be written: {itemCode, qty, ts}. A row is a likely twin when it is the same item and quantity,
// within `days` of it. Gives the newest such row or null.
// It is a WARNING, never a block: two real deliveries of the same count do happen.
function ssLikelyTwin(rows,cand,days){
  const span=(days==null?3:days)*864e5;
  return (rows||[]).filter(r=>r&&r.type==='received'&&!r.correction&&r.itemCode===cand.itemCode&&Math.abs(ssNum(r.qty)-ssNum(cand.qty))<SS_TOL
    &&Math.abs((Number(r.ts)||0)-(Number(cand.ts)||0))<=span).sort((a,b)=>b.ts-a.ts)[0]||null;
}

// Receive is for stock that has no bill; the reason is kept on the movement as `noBill`.
const SS_NO_BILL=[['return','Return from a customer or unit'],['transfer','Transfer in from another store'],['sample','Sample received'],['opening','Opening count (first count of an item)'],['other','Other (explain in notes)']];
const ssNoBillLabel=k=>(SS_NO_BILL.find(x=>x[0]===k)||[])[1]||'';
const SS_TWIN_DAYS=3;
// A purchase is one row, or a row and its corrections: what counts is what it added in the end (a voided purchase added nothing).
function ssNetReceived(rows){
  const out=[],by={};
  for(const r of rows||[]){
    if(!r||r.type!=='received')continue;
    if(!r.acctEntryId){out.push(r);continue;}
    const k=r.acctEntryId+'|'+r.itemCode;(by[k]=by[k]||[]).push(r);
  }
  for(const l of Object.values(by)){const first=l.find(r=>!r.correction);if(first)out.push({...first,qty:ssNum(l.reduce((s,r)=>s+ssNum(r.qty),0))});}
  return out.filter(r=>ssNum(r.qty)>0);
}
// What is about to be added ([{itemCode,qty}], a sized item as the total of its sizes) against what already came in, by either door. Lines of one item are added up. Gives [{itemCode,qty,row}], empty when there is nothing to ask about.
function ssTwinCands(lines){
  const by={};for(const l of lines||[])if(l&&l.itemCode&&ssNum(l.qty)>0)by[l.itemCode]=ssNum((by[l.itemCode]||0)+ssNum(l.qty));
  return Object.keys(by).sort().map(itemCode=>({itemCode,qty:by[itemCode]}));
}
function ssTwins(rows,lines,now){
  const net=ssNetReceived(rows);
  return ssTwinCands(lines).map(c=>({...c,row:ssLikelyTwin(net,{...c,ts:now},SS_TWIN_DAYS)})).filter(c=>c.row);
}
// "Add anyway" is an answer about these items and quantities only: a changed form is asked again.
const ssTwinSig=lines=>JSON.stringify(ssTwinCands(lines));

// A purchase whose stock is not in: it said so (stockPosted false) AND either a reason is written or it has been stuck for more than
// `graceMs` (a purchase is saved with stockPosted:false and turned true a moment later; a crash between leaves it false).
function ssStockUnposted(e,now,graceMs){
  if(!e||e.status==='void'||e.stockPosted!==false)return false;
  return !!e.stockError||(Number(now)||0)-(Number(e.ts)||0)>(graceMs==null?120000:graceMs);
}
// Does a Retry need to ask "the log shows nothing yet"? Only an entry saved BEFORE keyed rows existed (no stockV): a newer entry cannot post twice.
const ssRetryNeedsAsk=e=>!(e&&e.stockV>=2);

if(typeof module!=='undefined'&&module.exports){
  module.exports={SS_TOL,ssNum,ssHash,ssSafe,ssOpKey,ssMoveId,ssAcctRowId,ssPoIssueKey,ssAttempt,ssAttemptDone,ssAttemptOpen,ssStaleItem,ssStaleNeed,ssApplyDelta,ssLikelyTwin,SS_NO_BILL,SS_TWIN_DAYS,ssNoBillLabel,ssNetReceived,ssTwinCands,ssTwins,ssTwinSig,ssStockUnposted,ssRetryNeedsAsk};
}

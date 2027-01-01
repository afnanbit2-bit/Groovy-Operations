/* js/wh-core.js: the rules of the warehouse receiving, pure (no screen, no Firestore, no clock of its own). Prefix whi. Loaded after js/por-core.js, whose readers it uses.
   QC sends passed pieces with a Stock Transfer paper (STN): one STN = one batch, the rows of po.stockTransfers with the same transferId. The warehouse counts it and the count is
   added to `po.whIn`, a list that only grows, like po.moves:
     {id, what:'in', stn, sent:{S:n}, sizes:{S:n}, first:{S:n} (only after a recount), scanned:n, typed:n, why, day, at, by, byName}   a batch was counted
     {id, what:'undo', undo:<id>, why, day, at, by, byName}                                                                              an entry is taken back, never dropped
     {id, what:'tu', sizes:{S:+n or -n}, day, at, by, byName}                                                                            these pieces were corrected in Tradeunleashed
   Nothing is stored that can be added up. The screen and the saves: js/wh-receive.js. docs/claude/warehouse-receiving.md */
const WHI_FROM='2026-12-30';   // the release day. A batch booked before it is "before this screen": never waited for, never listed
const WHI_OWN_MS=24*3600000;   // so long a person may take back his own receipt
const WHI_MAX=400;             // entries on one PO
const _WHI_ORDER=['XXS','XS','S','M','L','XL','2XL','XXL','3XL','XXXL','4XL','5XL'],_WHI_ALIAS={XXL:'2XL',XXXL:'3XL','2XL':'XXL','3XL':'XXXL',ONE:'One size','ONE SIZE':'One size'};
const whiSizes=l=>{const at=z=>{const i=_WHI_ORDER.indexOf(String(z).toUpperCase());return i>=0?i:100+(parseInt(z,10)||0);};return[...new Set(l)].sort((a,b)=>at(a)-at(b)||(a<b?-1:1));};
const whiSum=m=>Object.keys(m||{}).reduce((t,z)=>t+(m[z]||0),0);
const _whiMap=m=>{const o={};if(_porObj(m))Object.keys(m).forEach(z=>{const n=_porWhole(m[z]);if(n!==null)o[z]=n;});return o;};
const _whiPlus=(a,b,k)=>{Object.keys(b).forEach(z=>{a[z]=(a[z]||0)+(k||1)*b[z];});return a;};
const _whiTrim=m=>{const o={};whiSizes(Object.keys(m)).forEach(z=>{if(m[z])o[z]=m[z];});return o;};      // only the sizes that are not 0
const _whiSame=(a,b)=>JSON.stringify(_whiTrim(a))===JSON.stringify(_whiTrim(b));
const whiPieces=m=>whiSizes(Object.keys(m)).map(z=>z+' '+(m[z]>0?'+':'')+m[z]).join(', ');

/* Everything that is known of one PO here.
   batches: [{stn, ms, day, by, sent:{size:n}, n, before, gone, got (the receipt that stands, or null), pieces, diff:{size:±n}}], oldest first. before: from before WHI_FROM.
   gone: a receipt whose STN is not on the PO any more; its pieces are a difference. The difference is always against the rows as they are now.
   left: pieces still open at QC. finished: QC closed the PO, nothing is open there and every batch was received.
   tu: {kind, due:{size:±n}}. add = not for overselling, the received pieces go into TU; fix = for overselling and finished, what TU has too many or too few; wait = for overselling, not
   finished; unknown = the PO does not say; none = nothing to do (a sample, a cancelled PO, or nothing came since WHI_FROM). */
function whiState(po){
  const P=_porObj(po)?po:{},Q=porQc(P),v2=P.flow===2,stage=porStageOf(P),log=_porList(P.whIn),undone=new Set(log.filter(e=>e.what==='undo').map(e=>e.undo));
  const stand=log.filter(e=>(e.what==='in'||e.what==='tu')&&!undone.has(e.id)),B=new Map();
  _porList(P.stockTransfers).forEach(r=>{
    const stn=_porStr(r.transferId).trim()||_porStr(r.id).trim(),z=_porStr(r.size).trim()||'No size',n=_porWhole(r.qty)||0,ms=porMs(r.ts);
    let b=B.get(stn);if(!b)B.set(stn,b={stn:stn,ms:ms,by:_porStr(r.by),sent:{}});
    b.sent[z]=(b.sent[z]||0)+n;if(ms!==null&&(b.ms===null||ms<b.ms))b.ms=ms;
  });
  stand.filter(e=>e.what==='in'&&!B.has(e.stn)).forEach(e=>B.set(e.stn,{stn:e.stn,ms:porMs(e.at),by:'',sent:{},gone:true}));
  const S={batches:[],sent:0,received:0,short:0,over:0,lastMs:null,left:v2?Q.sort+Q.repair+Q.ready+Q.box:0,odd:v2&&Q.odd,closedByQc:v2?Q.closed:stage==='completed'},old={},got={};
  [...B.values()].sort((a,b)=>(a.ms||0)-(b.ms||0)).forEach(b=>{
    b.sent=_whiTrim(b.sent);b.n=whiSum(b.sent);b.day=b.ms===null?'':porDay(b.ms);b.before=!b.gone&&(!b.stn||!b.day||b.day<WHI_FROM);
    b.got=stand.find(e=>e.what==='in'&&e.stn===b.stn)||null;b.pieces=b.got?_whiMap(b.got.sizes):{};b.diff=b.got?_whiTrim(_whiPlus(Object.assign({},b.pieces),b.sent,-1)):{};
    if(!b.got&&b.n<=0)return;                                                          // booked and taken off again: no pieces travel
    S.batches.push(b);
    if(b.before){_whiPlus(old,b.sent);return;}
    S.sent+=b.n;if(!b.got)return;
    _whiPlus(got,b.pieces);S.received+=whiSum(b.pieces);S.lastMs=Math.max(S.lastMs||0,porMs(b.got.at)||0);
    Object.values(b.diff).forEach(n=>{if(n<0)S.short-=n;else S.over+=n;});
  });
  const mine=S.batches.filter(b=>!b.before);
  S.any=mine.length>0;S.open=mine.filter(b=>!b.got);S.before=whiSum(old);
  S.finished=S.closedByQc&&!(v2&&Q.open)&&!S.open.length;
  const marks=stand.filter(e=>e.what==='tu').reduce((t,e)=>_whiPlus(t,_whiMap(e.sizes)),{}),
    kind=!S.any||stage==='cancelled'||P.poType==='sample'?'none':P.oversell===false?'add':P.oversell===true?S.finished?'fix':'wait':'unknown',due=Object.assign({},got);
  if(kind==='fix')_whiPlus(_whiPlus(due,old),_whiMap(P.sizes),-1);                      // what went over before this screen was never counted here: it stands as QC sent it
  S.tu={kind:kind,due:kind==='add'||kind==='fix'?_whiTrim(_whiPlus(due,marks,-1)):{}};
  return S;
}
/* For the PO view: one row for each stage, by size. A row nobody wrote is null. */
function whiTable(po,S){
  const P=_porObj(po)?po:{},D=k=>_porList(P.qcDispositions).filter(e=>k.indexOf(e.kind)>=0).reduce((t,e)=>_whiPlus(t,{[_porStr(e.size)]:_porWhole(e.qty)||0}),{});
  const mine=S.batches.filter(b=>!b.before),add=(l,f)=>l.reduce((t,b)=>_whiPlus(t,f(b)),{}),got=mine.filter(b=>b.got);
  const rows=[['Cut',porMs(P.cutAt)!==null?_whiMap(P.cutQty):null],['Passed',D(['passed','rework_to_barcode'])],['Sent',add(mine,b=>b.sent)],['Received',add(got,b=>b.pieces)],['Short or over',add(got,b=>b.diff),true],['B-stock',D(['bstock','rework_to_bstock'])]];
  if(S.before)rows.splice(2,0,['Sent before',add(S.batches.filter(b=>b.before),b=>b.sent)]);
  return{sizes:whiSizes(rows.flatMap(r=>Object.keys(r[1]||{}).filter(z=>r[1][z]))),rows:rows.map(r=>({label:r[0],by:r[1],sign:!!r[2],n:r[1]?whiSum(r[1]):null}))};
}
/* What the PO waits for, in easy words; [] when it is finished. */
function whiWaits(S){
  const l=S.open.map(b=>`${b.stn} is not received yet (${b.n} pieces)`);
  if(S.odd)l.push("QC's numbers do not add up");else if(S.left>0)l.push(`QC still has ${S.left} ${S.left===1?'piece':'pieces'}`);
  if(!S.closedByQc)l.push('QC has not closed this PO');
  return l;
}

/* ── urgent units (js/urgent-core.js owns the lines and the sharing out; here is only what the warehouse received) ── */
// What stands of the receipts of one PO, as urgPlan wants a count (its o.counts): [{size, n, at}]. A receipt that was taken back is not in it.
function whiUrgCounts(po){
  const log=_porList(po&&po.whIn),undone=new Set(log.filter(e=>e.what==='undo').map(e=>e.undo));
  return log.filter(e=>e.what==='in'&&!undone.has(e.id)).flatMap(e=>{const m=_whiMap(e.sizes);return Object.keys(m).map(z=>({size:z,n:m[z],at:porMs(e.at)||0}));});
}
/* Each open line, in the order of urgOpen: {line, got, by:{size:n}, sure, left, enough}. got: pieces received after the line was written, of its PO or else of its article. Who gets which piece is urgPlan's
   alone: the earliest due first, then the oldest; a PO or a size that another line names is left for that line; a line that arrived keeps its pieces; no piece counts for two lines.
   pos: the POs this page holds, null: not read, then got and left are null. since: the day from which every receipt is on hand. An older line may have got more than is seen here: sure is false. */
function whiUrgent(lines,pos,since){
  return urgPlan(lines,pos,{counts:{wh:whiUrgCounts}}).map(r=>{
    const got=pos?r.n.wh:null,left=pos?Math.max(0,r.line.units-got):null;
    return{line:r.line,got:got,by:r.by.wh||{},sure:!!pos&&r.line.at>=(since||0),left:left,enough:left===0};
  });
}
/* How many units of one line this waiting batch could still fill (of the sizes that are in it). 0: none. */
function whiUrgFill(r,po,b){
  const l=r.line;if(!r.left||l.poId&&l.poId!==po.id||_porStr(l.code).trim().toUpperCase()!==_porStr(po.code).trim().toUpperCase())return 0;
  return l.sizes?Object.keys(l.sizes).reduce((t,z)=>t+(b.sent[z]>0?Math.max(0,l.sizes[z]-(r.by[z]||0)):0),0):r.left;
}
/* The marks on the waiting batches, in the shape of urgMarks: {'PO|STN': [{n, of}]}. of: how many POs have a batch here that could fill these n units, so 40 units are not read as 40 from each.
   Not urgMarks itself: it goes by PO, leaves out a PO that QC has closed, and does not know the sizes in a batch. waits: [{po, b}] */
function whiUrgMarks(plan,waits){
  const o={};
  plan.forEach(r=>{
    const l=waits.map(w=>({k:w.po.id+'|'+w.b.stn,po:w.po.id,n:whiUrgFill(r,w.po,w.b)})).filter(x=>x.n),pos=[...new Set(l.map(x=>x.po))],key=pos.join();
    l.forEach(x=>{const m=o[x.k]=o[x.k]||[],y=m.find(z=>z.key===key);if(y)y.n+=x.n;else m.push({n:x.n,of:pos.length,key:key});});
  });
  Object.values(o).flat().forEach(x=>{delete x.key;});return o;
}

/* ── the barcode on a piece ── */
/* {BARCODE: [sizes]} of one article, from its two product records (shopify_articles, articles; either may be null). known: the sizes of the PO, whose spelling is kept (2XL, XXL). */
const whiSize=(z,known)=>{const s=String(z).trim(),a=_WHI_ALIAS[s.toUpperCase()];return known.indexOf(s)>=0?s:a&&known.indexOf(a)>=0?a:known.find(k=>k.toUpperCase()===s.toUpperCase())||s;};
function whiBars(shop,art,known){
  const M=new Map(),put=(c,z)=>{const k=_porStr(c).trim().toUpperCase(),s=whiSize(z,known);if(!k)return;const l=M.get(k)||[];if(l.indexOf(s)<0)l.push(s);M.set(k,l);};
  const V=_porObj(shop)&&_porObj(shop.variants)?shop.variants:{},A=_porObj(art)&&_porObj(art.bars)?art.bars:{};
  Object.keys(V).forEach(z=>[].concat(V[z]).filter(_porObj).forEach(v=>[v].concat(_porList(v.also)).forEach(x=>put(x.barcode,z))));
  Object.keys(A).forEach(z=>put(A[z],z));
  return M;
}
/* The sizes a scanned code can be: [] = not a piece of this article, two = the same barcode is on two sizes. A code that is not on file is read as CODE-SIZE. */
function whiPiece(bars,code,known,raw){
  const c=_porStr(raw).trim().toUpperCase(),own=_porStr(code).trim().toUpperCase()+'-';if(bars.has(c))return bars.get(c);
  if(own.length<2||c.indexOf(own)!==0)return[];
  const s=whiSize(c.slice(own.length),known);
  return known.indexOf(s)>=0||_WHI_ORDER.indexOf(s)>=0||/^\d{2}$/.test(s)?[s]:[];
}

/* ── counting: {typed:{S:'12'}, scan:{S:3}, first:{S:n} or null, again:[sizes to count once more], sent: the paper that the first count was held against} ── */
const whiFresh=()=>({typed:{},scan:{},first:null,again:[]});
const whiTouched=(c,z)=>!!c.scan[z]||c.typed[z]!==undefined&&c.typed[z]!=='';
const whiOf=(c,z)=>(Number(c.typed[z])||0)+(c.scan[z]||0);
const whiLocked=(c,z)=>!!c.first&&c.first[z]!==undefined&&c.again.indexOf(z)<0;         // it was right the first time
const whiCounted=c=>whiSizes(Object.keys(c.typed).concat(Object.keys(c.scan))).filter(z=>whiTouched(c,z));
function whiTotal(c){return whiCounted(c).reduce((t,z)=>t+whiOf(c,z),0);}
/* The count as it stands against the paper of now. QC changed the paper between the first and the second count: then nothing is "right the first time" any more, and it is judged from the start. */
const whiOnPaper=(c,sent)=>c.first&&!_whiSame(_whiMap(c.sent),sent)?Object.assign({},c,{first:null,again:[],sent:null}):c;
/* Save was pressed. -> {go:'empty'} | {go:'again', count, sizes}: these sizes are not as sent, they are emptied and counted once more | {go:'miss', sizes}: not counted yet the second
   time | {go:'save', sizes, first, scanned, typed} */
function whiStep(c,sent){
  const all=whiSizes(Object.keys(sent).concat(whiCounted(c),c.first?Object.keys(c.first):[])),now={};all.forEach(z=>{now[z]=whiOf(c,z);});
  if(!whiCounted(c).length&&!c.first)return{go:'empty'};
  if(!c.first){
    const bad=all.filter(z=>now[z]!==(sent[z]||0));
    if(bad.length){const cut=m=>Object.fromEntries(Object.keys(m).filter(z=>bad.indexOf(z)<0).map(z=>[z,m[z]]));return{go:'again',sizes:bad,count:{typed:cut(c.typed),scan:cut(c.scan),first:now,again:bad,sent:sent}};}
  }else{const miss=c.again.filter(z=>!whiTouched(c,z));if(miss.length)return{go:'miss',sizes:miss};}
  return{go:'save',sizes:now,first:c.first,scanned:whiSum(c.scan),typed:whiSum(now)-whiSum(c.scan)};
}

/* ── adding to the list ── */
// job: what a person does here, never who he is. 'warehouse' receives, 'boss' does everything, anything else only looks. js/wh-receive.js (whiJob) reads it from the login
const whiMay=(job,what)=>job==='boss'||job==='warehouse'&&what==='in';
const whiMayUndo=(e,who,now)=>whiMay(who.job,'undo')||e.what==='in'&&e.by===who.u&&whiMay(who.job,'in')&&now-(porMs(e.at)||0)<=WHI_OWN_MS;
/* The one gate for every save, on the PO as the server has it now. e: the new entry without its stamp. who: {u,name,job}. now: when he pressed.
   seen: only for an entry that waited on a device: how long the list was when he pressed (the list only grows).
   -> {list}: write this as whIn | {same:true}: it is saved already | {code, error} */
function whiAdd(po,e,who,now,seen){
  const no=(code,error)=>({code:code,error:error});if(!_porObj(po))return no('missing','This PO is not on file any more.');
  const log=_porList(po.whIn),S=whiState(po),out={};
  if(log.some(x=>x.id===e.id))return{same:true};
  if(!whiMay(who.job,e.what==='tu'?'tu':'in'))return no('forbidden',e.what==='tu'?'Only Afnan, Ammar and Mustafa mark this.':'Only the warehouse, Afnan, Ammar and Mustafa receive pieces.');
  if(e.what==='in'){
    const b=S.batches.find(x=>x.stn===e.stn&&!x.gone),n=Object.values(e.sizes||{});
    if(porStageOf(po)==='cancelled')return no('refused','This PO is cancelled. Tell Mustafa before you put the pieces away.');
    if(!b)return no('refused',`${e.stn} is not on ${po.id}.`);
    if(b.before)return no('refused',`${e.stn} was sent before this screen was used. It is not counted here.`);
    if(b.got&&b.got.by===who.u&&_whiSame(_whiMap(b.got.sizes),_whiMap(e.sizes)))return{same:true};   // the answer to his first try was lost and he pressed again
    if(b.got)return no('stale',`${b.got.byName||b.got.by} received ${b.stn} already: ${whiSum(b.pieces)} pieces.`);
    if(!_whiSame(b.sent,_whiMap(e.sent)))return no('stale',`QC changed ${b.stn} after you counted it. Look again, then save.`);
    if(typeof seen==='number'&&log.slice(seen).some(x=>x.what==='undo'&&log.some(y=>y.id===x.undo&&y.stn===e.stn)))return no('stale',`${b.stn} was received and taken back after you counted it. Look again, then save.`);
    if(!n.length||n.some(x=>_porWhole(x)===null||x<0||x>99999))return no('invalid','Write whole numbers.');
  }else if(e.what==='undo'){
    const t=log.find(x=>x.id===e.undo&&(x.what==='in'||x.what==='tu'));if(!t)return no('refused','That entry is not on this PO.');
    if(log.some(x=>x.what==='undo'&&x.undo===e.undo))return{same:true};
    if(!whiMayUndo(t,who,now))return no('forbidden',t.what==='tu'?'Only Afnan, Ammar and Mustafa take this back.':'After 24 hours, or for the receipt of somebody else, ask Mustafa to take it back.');
    if(!_porStr(e.why).trim())return no('invalid','Write why it is taken back.');
  }else if(e.what==='tu'){
    if(!whiSum(Object.fromEntries(Object.entries(S.tu.due).map(x=>[x[0],Math.abs(x[1])]))))return no('stale','There is nothing to correct in TU for this PO now.');
    if(!_whiSame(S.tu.due,_whiMap(e.sizes)))return no('stale',`The pieces changed. It is now ${whiPieces(S.tu.due)}. Look again.`);
  }else return no('invalid','Not known what to save.');
  if(log.length>=WHI_MAX)return no('refused','This PO has too many entries. Tell Afnan.');
  Object.keys(e).forEach(k=>{if(e[k]!==undefined&&e[k]!==null)out[k]=e[k];});
  const at=Math.max(now,log.reduce((m,x)=>Math.max(m,(porMs(x.at)||0)+1),0));           // always after what is there, also when this clock is behind
  return{list:log.concat(Object.assign(out,{day:porDay(now),at:at,by:who.u,byName:who.name}))};
}

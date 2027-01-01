/* js/rtd-core.js: the rules of "Returns by scan", with no page and no database. Prefix rtd. The screen is js/returns-desk.js.
   One document per returned box that was opened and checked: return_checks/{CN}. That the box ARRIVED stays in courier_returns/{CN} (js/warehouse-returns.js), which is not changed here.
   What is due in Tradeunleashed (TU) is always worked out: good pieces of a standing check + pieces QC repaired, less what was marked as added in TU. It can be negative: then pieces come off.
   Every change is a pure function (the document as the server has it now, what was pressed, who, when) -> {doc} | {same:true} saved already | {code, error}. Nothing is dropped: a check that
   is taken back goes to `undone`, a mark that is taken back gets an entry of its own. docs/claude/warehouse-fulfilment.md, "Returns by scan" */
const RTD_FROM='2027-01-01';        // release day: boxes received before it are not asked for. Set it when it goes live
const RTD_BACK_FROM='2026-12-10';   // arrivals are recorded since this day: an older parcel may have come without a record
const RTD_LATE=14;                  // days on the way back before "Ask the courier"
const RTD_WHY=['Stain','Tear','Worn or washed','Print fault','Stitching fault','Other'];
const RTD_FIELDS=['cn','courier','order','exchangeOf','holds','listed','denim','status','lines','note','checkedAt','checkedDay','checkedBy','checkedByName','sid','undone','tuDue','tuAt','tuLog','qcDue','qcAt','qcLog','rev','updatedAt','updatedBy'];
const RTD_MAX_LINES=60,RTD_MAX_LOG=60,RTD_MAX_UNDONE=20,RTD_MAX_PCS=999;

/* ── words, days, codes ── */
const rtdDay=ms=>{const n=Number(ms);return isFinite(n)&&n>0?new Date(n+5*3600000).toISOString().slice(0,10):'';};   // the Pakistan day
const rtdDays=(day,now)=>{const a=Date.parse(String(day||'').slice(0,10)+'T00:00:00Z'),b=Date.parse(rtdDay(now)+'T00:00:00Z');return isNaN(a)||isNaN(b)?null:Math.max(0,Math.round((b-a)/86400000));};
const rtdPcs=n=>n+(n===1?' piece':' pieces');
const rtdKey=s=>String(s==null?'':s).trim().toUpperCase();
/* A size label: article code, then the size. A cap has no size. Jeans have their waist. {art,size} | null */
function rtdSku(s){
  const m=/^([A-Z]{2,4}\d{2,5}(?:-[TB])?)(?:-([A-Z0-9]{1,5}))?$/.exec(rtdKey(s).replace(/\s*-\s*/g,'-'));   // "GH043 -M" is typed in Shopify now and then
  return m?{art:m[1],size:({XXL:'2XL',XXXL:'3XL'})[m[2]]||m[2]||'One size'}:null;
}
/* One spelling of a label: GH043-XXL is GH043-2XL. Anything else stays as it is */
const rtdLabel=s=>{const p=rtdSku(s);return p?p.art+(p.size==='One size'?'':'-'+p.size):rtdKey(s);};
const rtdCourier=cn=>/^\d{14}$/.test(cn)?'PostEx':/^(?:[A-Z]{2,5}\d{6,}|\d{12})$/.test(cn)?'Bridge':'Other';
/* What was scanned? The lines of the open box and the product list (known: it is in there) are asked before the shape. 'piece' | 'box' */
function rtdKind(code,open,known){
  const c=rtdKey(code);
  if(/^\d{14}$/.test(c)||/^[A-Z]{2,5}\d{6,}$/.test(c))return'box';
  if(known||rtdSku(c))return'piece';
  return open&&/^\d{8}$|^\d{11,13}$/.test(c)&&!/^\d{12}$/.test(c)?'piece':'box';      // 8, 11 and 13 digits are a barcode; 12 may be a Bridge box; less is an order number
}
/* The number in an order name: #6001, #6001_2, EX6001 -> 6001. '' when there is none */
const rtdOrderNo=ref=>{const m=/^(?:#|EX\s*#?)?(\d{1,10})(?:_\d+)*$/i.exec(String(ref==null?'':ref).trim());return m?m[1]:'';};

/* ── the pieces of a box ── */
/* Items of the order ({title,variant,sku,qty}, js/warehouse-returns.js wrtItemsOf) -> one line per piece-size. qty is what was ORDERED: a voided order has nothing left in Shopify, its box is still full.
   skip(sku): a Babar piece, counted on the receipt already. */
function rtdLines(items,skip){
  const out=[];
  (items||[]).forEach(i=>{
    const sku=rtdLabel(i.sku),p=rtdSku(sku);if(sku&&skip&&skip(sku))return;
    const key=sku||rtdKey((i.title||'Piece')+' '+(i.variant||'')).slice(0,60),n=Math.max(1,Math.min(RTD_MAX_PCS,Math.floor(Number(i.qty)||1))),have=out.find(l=>l.sku===key&&!l.extra);
    if(have)have.want+=n;
    else out.push({sku:key,title:String(i.title||key).slice(0,120),size:String(p?p.size:String(i.variant||'').split(' / ').pop()||'-').slice(0,20),want:n,good:0,bad:0,miss:0,why:'',extra:false});
  });
  return out.slice(0,RTD_MAX_LINES);
}
/* The courier's own text says how many of a label went into THIS box ({title,sku,qty}, wrtItemsFromDetail). A split order: 2 ordered, 1 in each box. It only ever makes the number smaller. */
function rtdInBox(lines,listed){
  const m={};(listed||[]).forEach(i=>{const k=rtdLabel(i.sku);m[k]=(m[k]||0)+i.qty;});
  return lines.map(l=>m[l.sku]<l.want?Object.assign({},l,{want:m[l.sku]}):l);
}
const rtdN=l=>l.good+l.bad+l.miss;
const rtdLeft=l=>l.extra?0:Math.max(0,l.want-rtdN(l));
const _rtdWith=(d,i,x)=>Object.assign({},d,{lines:d.lines.map((l,j)=>j===i?Object.assign({},l,x):l)});
/* One press of Good, Damaged or Missing (what: 'good' | 'bad' | 'miss'). With room left it marks one more piece; on a full line it changes one piece that was marked something else. */
function rtdMark(d,i,what){
  const l=d.lines[i];if(!l||l.extra&&what==='miss')return d;
  const x={};
  if(rtdLeft(l)>0)x[what]=l[what]+1;
  else{const from=['good','bad','miss'].filter(k=>k!==what&&l[k]>0).sort((a,b)=>l[b]-l[a])[0];if(!from)return d;x[from]=l[from]-1;x[what]=l[what]+1;}
  const n=_rtdWith(d,i,x);if(!n.lines[i].bad)n.lines[i].why='';return n;
}
const rtdClear=(d,i)=>d.lines[i].extra?Object.assign({},d,{lines:d.lines.filter((l,j)=>j!==i)}):_rtdWith(d,i,{good:0,bad:0,miss:0,why:''});
const rtdAllGood=d=>Object.assign({},d,{lines:d.lines.map(l=>rtdLeft(l)?Object.assign({},l,{good:l.good+rtdLeft(l)}):l)});
const rtdWhy=(d,i,why)=>_rtdWith(d,i,{why:String(why||'').slice(0,120)});
/* A piece was scanned. {d, i, said:'good'} | {said:'full'} the line is full: ask before one more is added | {d, i, said:'extra'} it is not in this order.
   more: the person said there really is one more. */
function rtdPiece(d,p,more){
  const sku=rtdLabel(p.sku),i=d.lines.findIndex(l=>l.sku===sku&&!l.extra),l=d.lines[i];
  if(l&&rtdLeft(l))return{d:_rtdWith(d,i,{good:l.good+1}),i:i,said:'good'};
  if(l&&l.miss)return{d:_rtdWith(d,i,{good:l.good+1,miss:l.miss-1}),i:i,said:'good'};
  const j=d.lines.findIndex(x=>x.sku===sku&&x.extra),e=d.lines[j];
  if((l||e)&&!more)return{d:d,i:l?i:j,said:'full'};
  if(e)return rtdN(e)>=RTD_MAX_PCS?{d:d,i:j,said:'full'}:{d:_rtdWith(d,j,{good:e.good+1}),i:j,said:'extra'};
  if(d.lines.length>=RTD_MAX_LINES)return{d:d,i:-1,said:'full'};
  return{d:Object.assign({},d,{lines:d.lines.concat({sku:sku,title:String(p.title||sku).slice(0,120),size:String(p.size||'-').slice(0,20),want:0,good:1,bad:0,miss:0,why:'',extra:true})}),i:d.lines.length,said:'extra'};
}
/* Why it cannot be saved yet. '' = it can. d: {holds,listed,only,lines}. only: the box held nothing but Babar pieces.
   An old piece of an exchange: the customer sends back one or some of the order, so the rest is not "missing". */
function rtdTodo(d){
  if(!d.holds)return'First say what is in the box.';
  const n=d.lines.reduce((a,l)=>a+rtdN(l),0),left=d.holds==='old'?0:d.lines.reduce((a,l)=>a+rtdLeft(l),0),w=d.lines.find(l=>l.bad&&(!l.why||l.why==='Other'));
  if(!n&&!d.only)return d.holds==='old'?'Mark the piece that is in the box.':'Mark each piece: Good, Damaged or Missing.';
  if(left)return rtdPcs(left)+' not marked yet.';
  if(w)return w.why?'Write what is wrong with '+w.sku+'.':'Say what is wrong with '+w.sku+'.';
  return'';
}

/* ── what is due ── */
const _rtdAdd=(m,k,n)=>{m[k]=(m[k]||0)+n;if(!m[k])delete m[k];return m;};
const _rtdL=x=>Array.isArray(x)?x:[];
const rtdQcLive=c=>{const gone=new Set(_rtdL(c.qcLog).filter(e=>e.to==='back').map(e=>e.undo));return _rtdL(c.qcLog).filter(e=>e.to!=='back'&&!gone.has(e.id));};   // decisions that stand
/* In TU and not marked yet: {sku: pieces}. Less than 0: take off. */
function rtdDue(c){
  const m={};if(!c)return m;
  if(c.status==='checked'){c.lines.forEach(l=>{if(l.good)_rtdAdd(m,l.sku,l.good);});rtdQcLive(c).forEach(e=>{if(e.to==='good')_rtdAdd(m,e.sku,e.n);});}
  _rtdL(c.tuLog).forEach(e=>Object.keys(e.m||{}).forEach(k=>_rtdAdd(m,k,-e.m[k])));
  return m;
}
/* Damaged and not decided by QC yet: {sku: pieces} */
function rtdQcLeft(c){
  const m={};if(!c||c.status!=='checked')return m;
  c.lines.forEach(l=>{if(l.bad)_rtdAdd(m,l.sku,l.bad);});rtdQcLive(c).forEach(e=>_rtdAdd(m,e.sku,-e.n));
  Object.keys(m).forEach(k=>{if(m[k]<0)delete m[k];});return m;
}
const _rtdFlag=c=>{c.tuDue=Object.keys(rtdDue(c)).length>0;c.qcDue=Object.keys(rtdQcLeft(c)).length>0;return c;};
const rtdLineOf=(c,sku)=>c.lines.find(l=>l.sku===sku)||_rtdL(c.undone).flatMap(u=>u.lines).find(l=>l.sku===sku)||{sku:sku,title:sku,size:(rtdSku(sku)||{size:'-'}).size};
/* The list For TU over all boxes. A plus and a minus of one article-size stay two rows, so each box is marked right. [{sku,title,size,n,boxes:[{cn,order,n}]}] */
function rtdTuRows(checks){
  const by=new Map();
  checks.forEach(c=>{const m=rtdDue(c);Object.keys(m).forEach(k=>{const id=(m[k]>0?'+':'-')+k,l=rtdLineOf(c,k),r=by.get(id)||{id:id,sku:k,title:l.title,size:l.size,n:0,boxes:[]};r.n+=m[k];r.boxes.push({cn:c.cn,order:c.order,n:m[k]});by.set(id,r);});});
  return[...by.values()].sort((a,b)=>(b.n>0)-(a.n>0)||(a.title<b.title?-1:a.title>b.title?1:a.sku<b.sku?-1:1));
}
/* The pieces that wait for QC, one row per piece. */
const rtdQcRows=checks=>checks.flatMap(c=>{const m=rtdQcLeft(c);return Object.keys(m).flatMap(k=>{const l=rtdLineOf(c,k);return Array.from({length:m[k]},(x,i)=>({cn:c.cn,order:c.order,sku:k,title:l.title,size:l.size,why:(c.lines.find(y=>y.sku===k&&y.bad)||{}).why||'',at:c.checkedAt,by:c.checkedByName,no:i}));});}).sort((a,b)=>a.at-b.at);

/* ── the changes. who: {u, name, wh: may receive and check, qc: may decide about damaged pieces}; the screen fills it from the app's own checks ── */
const _rtdNot=(code,error)=>({code:code,error:error});
const _rtdWho=(c,who,now)=>Object.assign(c,{rev:(c.rev||0)+1,updatedAt:Math.max(now,(c.updatedAt||0)+1),updatedBy:who.u});
const _rtdCopy=x=>JSON.parse(JSON.stringify(x));
/* The check of a box. e: {sid, seen: the rev he looked at (0: none), cn, courier, order, exchangeOf, holds, listed, denim, only, note, lines} */
function rtdSave(cur,e,who,now){
  if(!who.wh)return _rtdNot('forbidden','Only the warehouse, Afnan, Ammar and Mustafa check returns.');
  if(cur&&(cur.sid===e.sid||_rtdL(cur.undone).some(u=>u.sid===e.sid)))return{same:true,doc:cur};
  if(cur&&cur.status==='checked')return _rtdNot('stale',(cur.checkedByName||cur.checkedBy)+' checked this box already. What you marked was not saved.');
  if(cur&&cur.rev!==e.seen)return _rtdNot('stale','Somebody changed this box after you opened it. Look again, then save.');
  const todo=rtdTodo(e);if(todo)return _rtdNot('invalid',todo);
  if(e.lines.length>RTD_MAX_LINES||e.lines.some(l=>[l.want,l.good,l.bad,l.miss].some(n=>!Number.isInteger(n)||n<0||n>RTD_MAX_PCS)))return _rtdNot('invalid','The numbers are not right.');
  const lines=(e.holds==='old'?e.lines.filter(l=>rtdN(l)):e.lines).map(l=>({sku:l.sku,title:l.title,size:l.size,want:l.want,good:l.good,bad:l.bad,miss:l.miss,why:l.bad?l.why:'',extra:!!l.extra}));
  const c=Object.assign({undone:[],tuAt:0,tuLog:[],qcAt:0,qcLog:[],rev:0},cur?_rtdCopy(cur):{},{cn:e.cn,courier:e.courier,order:String(e.order||'').slice(0,60),exchangeOf:String(e.exchangeOf||'').slice(0,20),holds:e.holds,listed:!!e.listed,denim:!!e.denim,status:'checked',lines:lines,
    note:String(e.note||'').trim().slice(0,300),checkedAt:now,checkedDay:rtdDay(now),checkedBy:who.u,checkedByName:String(who.name||who.u).slice(0,60),sid:e.sid});
  return{doc:_rtdFlag(_rtdWho(c,who,now))};
}
/* Take a check back. Pieces already marked in TU stay marked, so they come up as "take off in TU". */
function rtdUndo(cur,e,who,now){
  if(!who.wh)return _rtdNot('forbidden','Only the warehouse, Afnan, Ammar and Mustafa take a check back.');
  if(!cur)return _rtdNot('missing','This box has no check.');
  if(_rtdL(cur.undone).some(u=>u.id===e.id))return{same:true,doc:cur};
  if(cur.status!=='checked'||cur.sid!==e.sid)return _rtdNot('stale','This check is not there any more. Look again.');
  if(rtdQcLive(cur).length)return _rtdNot('refused','QC has decided about a damaged piece of this box. QC takes that back first.');
  if(String(e.why||'').trim().length<3)return _rtdNot('invalid','Write why it is taken back.');
  if(_rtdL(cur.undone).length>=RTD_MAX_UNDONE)return _rtdNot('refused','This box was taken back too many times. Tell Afnan.');
  const c=_rtdCopy(cur);
  c.undone=_rtdL(c.undone).concat({id:e.id,sid:c.sid,at:now,by:who.u,byName:String(who.name||who.u).slice(0,60),why:String(e.why).trim().slice(0,200),holds:c.holds,lines:c.lines,checkedAt:c.checkedAt,checkedBy:c.checkedBy,checkedByName:c.checkedByName});
  c.status='undone';
  return{doc:_rtdFlag(_rtdWho(c,who,now))};
}
/* Done in TU for one or more article-sizes of this box. e: {id, m:{sku: pieces he saw}} */
function rtdTu(cur,e,who,now){
  if(!who.wh)return _rtdNot('forbidden','Only the warehouse, Afnan, Ammar and Mustafa mark this.');
  if(!cur)return _rtdNot('missing','This box has no check.');
  if(_rtdL(cur.tuLog).some(x=>x.id===e.id))return{same:true,doc:cur};
  const due=rtdDue(cur),k=Object.keys(e.m);
  if(!k.length||k.some(s=>due[s]!==e.m[s]))return _rtdNot('stale','The pieces changed, or somebody marked them already. The list is read again. Look at it before you press.');
  if(_rtdL(cur.tuLog).length>=RTD_MAX_LOG)return _rtdNot('refused','This box has too many marks. Tell Afnan.');
  const c=_rtdCopy(cur);c.tuLog=_rtdL(c.tuLog).concat({id:e.id,at:now,by:who.u,byName:String(who.name||who.u).slice(0,60),undo:'',m:Object.assign({},e.m)});c.tuAt=now;
  return{doc:_rtdFlag(_rtdWho(c,who,now))};
}
function rtdTuBack(cur,e,who,now){
  if(!who.wh)return _rtdNot('forbidden','Only the warehouse, Afnan, Ammar and Mustafa take this back.');
  const log=_rtdL(cur&&cur.tuLog),t=log.find(x=>x.id===e.undo&&!x.undo);
  if(log.some(x=>x.undo===e.undo))return{same:true,doc:cur};
  if(!t)return _rtdNot('missing','That mark is not there any more.');
  if(log.length>=RTD_MAX_LOG)return _rtdNot('refused','This box has too many marks. Tell Afnan.');
  const c=_rtdCopy(cur),m={};Object.keys(t.m).forEach(k=>{m[k]=-t.m[k];});
  c.tuLog=log.concat({id:e.id,at:now,by:who.u,byName:String(who.name||who.u).slice(0,60),undo:e.undo,m:m});c.tuAt=now;
  return{doc:_rtdFlag(_rtdWho(c,who,now))};
}
/* QC about ONE damaged piece. to: 'good' repaired, it goes to the list For TU | 'b' B grade */
function rtdQc(cur,e,who,now){
  if(!who.qc)return _rtdNot('forbidden','Only QC, Afnan, Ammar and Mustafa decide about damaged pieces.');
  if(!cur)return _rtdNot('missing','This box has no check.');
  if(_rtdL(cur.qcLog).some(x=>x.id===e.id))return{same:true,doc:cur};
  if(e.to!=='good'&&e.to!=='b')return _rtdNot('invalid','Not known what to save.');
  if(!(rtdQcLeft(cur)[e.sku]>0))return _rtdNot('stale','Somebody decided about this piece already.');
  if(_rtdL(cur.qcLog).length>=RTD_MAX_LOG)return _rtdNot('refused','This box has too many entries. Tell Afnan.');
  const c=_rtdCopy(cur);c.qcLog=_rtdL(c.qcLog).concat({id:e.id,at:now,by:who.u,byName:String(who.name||who.u).slice(0,60),sku:e.sku,to:e.to,n:1,undo:''});c.qcAt=now;
  return{doc:_rtdFlag(_rtdWho(c,who,now))};
}
function rtdQcBack(cur,e,who,now){
  if(!who.qc)return _rtdNot('forbidden','Only QC, Afnan, Ammar and Mustafa take this back.');
  const log=_rtdL(cur&&cur.qcLog),t=log.find(x=>x.id===e.undo&&x.to!=='back');
  if(log.some(x=>x.to==='back'&&x.undo===e.undo))return{same:true,doc:cur};
  if(!t)return _rtdNot('missing','That entry is not there any more.');
  if(log.length>=RTD_MAX_LOG)return _rtdNot('refused','This box has too many entries. Tell Afnan.');
  const c=_rtdCopy(cur);c.qcLog=log.concat({id:e.id,at:now,by:who.u,byName:String(who.name||who.u).slice(0,60),sku:t.sku,to:'back',n:t.n,undo:e.undo});c.qcAt=now;
  return{doc:_rtdFlag(_rtdWho(c,who,now))};
}

/* ── the lists ── */
/* Boxes that are here and not checked, the oldest first. receipts: courier_returns documents. checks: Map cn -> check | null */
const rtdToCheck=(receipts,checks)=>receipts.filter(r=>r&&r.status==='received'&&String(r.receivedDay||'')>=RTD_FROM&&!((checks.get(r.trackingNumber)||{}).status==='checked')).sort((a,b)=>a.receivedAt-b.receivedAt);
/* Since when does the courier say that the parcel comes back? PostEx: the start of the last run of "returned" in statusHistory. Without one only the booking day is known. {day, booked:true|false} */
function rtdSince(x){
  const h=_rtdL(x.statusHistory);let at=0;
  for(let i=h.length-1;i>=0&&h[i]&&h[i].category==='returned';i--)at=Number(h[i].at)||at;
  return at?{day:rtdDay(at),booked:false}:{day:String(x.transactionDate||'').slice(0,10),booked:true};
}
/* A bridge_parcels document that Bridge says is returned (its own words: Returned, Returned Confirmed) -> a row, or null. A stand-in parcel never left. */
function rtdBridgeRow(id,x){
  const cn=rtdKey(x&&x.trackingNumber).replace(/\s/g,'');
  if(!cn||x.mode==='test'||/^TEST-/.test(cn)||x.stage!=='returned'||!/^[A-Z0-9-]{6,40}$/.test(cn))return null;
  return{cn:cn,courier:'Bridge',order:'#'+(x.orderNumber||id),says:String(x.rawStatus||'Returned').slice(0,40),day:rtdDay(x.lastSyncAt)||rtdDay(x.bookedAt),booked:!x.lastSyncAt};
}
if(typeof module!=='undefined'&&module.exports)module.exports={RTD_FROM,RTD_LATE,RTD_WHY,RTD_FIELDS,rtdDay,rtdDays,rtdSku,rtdLabel,rtdCourier,rtdKind,rtdOrderNo,rtdLines,rtdInBox,rtdLeft,rtdMark,rtdClear,rtdAllGood,rtdWhy,rtdPiece,rtdTodo,rtdDue,rtdQcLeft,rtdTuRows,rtdQcRows,rtdSave,rtdUndo,rtdTu,rtdTuBack,rtdQc,rtdQcBack,rtdToCheck,rtdSince,rtdBridgeRow};

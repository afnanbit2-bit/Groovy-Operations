/* js/stitch-money.js: the money rules of Stitching > Accounts. Prefix: stm. Pure: no DOM, no Firestore. Loaded after js/stitch-core.js (the counting) and js/piece-core.js (weeks, Monday to Sunday).
   Money is whole paisa, pieces are whole, so nothing is ever rounded. Nothing here is stored on a PO: what a piece earns is worked out from `pos/{id}.stitch` and the collection `stitch_book`, whose documents are
     codes             {t:'codes', of:{CODE:[{g:<group id>, or '' when it was taken out, at}]}, open:<id of the opening balance, or ''>, rev}: which group an article is in since when (the last one is now), so it is never in two
     group             {t:'group', name, draft:{ops,by,byName,at}|null, locked:[{ops,codes,at,by,byName}], rev}. ops: {overlock:1250, singer:0, 'Button hole':200, labels:300}, paisa for a piece, 0: not used, absent, or null for one added by name: no rate yet
     payment           {t:'pay', day, paisa, how:'cash'|'bank', note, at, by, byName, back:{at,by,byName,why}|absent}
     correction        {t:'adj', day, paisa (plus: owed to stitching, minus: off it), note, ..., open:true (the opening balance: work and payments before its day are in it; only the one that `codes` names counts)}
   A locked version is never changed. docs/claude/stitching-accounts.md. */
const STM_OPS=Object.freeze(['overlock','singer','kansai','flatlock']),STM_ALL=Object.freeze([...STM_OPS,'labels']);
const STM_RATE_MAX=1e6,STM_MAX=1e10;                                                // paisa: Rs 10,000 for a piece, Rs 100,000,000 for one payment

/* Rupees as typed -> paisa, or null: "12", "12.5", "1,250.75". */
function stmPaisa(t){
  const m=/^(\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.(\d{1,2}))?$/.exec(String(t==null?'':t).trim()),n=m?Number(m[1].replace(/,/g,''))*100+Number(((m[2]||'')+'00').slice(0,2)):null;
  return n===null||n>STM_MAX?null:n;
}
/* Paisa -> "1,250.50", and with the minus and "Rs" for a balance. Never a fraction of a paisa. */
function stmNum(p){const a=Math.abs(p);return String(Math.floor(a/100)).replace(/\B(?=(\d{3})+$)/g,',')+(a%100?'.'+String(a%100).padStart(2,'0'):'');}
const stmRs=p=>(p<0?'-':'')+'Rs '+stmNum(p);
const stmCode=c=>String(c||'').trim().toUpperCase();

/* ── rates ── */
// What one piece costs in a lot: the labels have their own rate, all other operations are the sewing.
const stmSum=(ops,lot)=>Object.keys(ops||{}).reduce((a,k)=>a+((k==='labels')===(lot==='labels')?ops[k]:0),0);
const stmOpsOf=(ops,lot)=>Object.keys(ops||{}).filter(k=>(k==='labels')===(lot==='labels')&&ops[k]>0);
// Every operation has a rate or "Not used", and something has a rate.
const stmFull=ops=>!!ops&&[...STM_ALL,...Object.keys(ops)].every(k=>Number.isInteger(ops[k]))&&Object.values(ops).some(v=>v>0);
const stmSame=(a,b)=>{const k=Object.keys(a||{});return k.length===Object.keys(b||{}).length&&k.every(x=>a[x]===(b||{})[x]);};
// The operations of a screen: the known ones in their order, then those added by name.
const stmKeys=list=>[...STM_OPS,...[...new Set(list.flatMap(o=>Object.keys(o||{})))].filter(k=>!STM_ALL.includes(k)).sort()];
// The group an article was in at a moment, '' for none. of: that of the document `codes`
const stmIn=(of,code,ms)=>((of[code]||[]).filter(x=>x.at<=ms).pop()||{}).g||'';
/* The documents of stitch_book, put together: {groups, of, since, pays, adjs, open, start, before, byCode}.
   A group: {id, name, rev, draft, locked, last (the newest locked version), ops (what its page shows), codes, state}. state: 'none' a rate is missing, 'wait' it waits for a lock, 'locked'.
   of: the group of each article now; since: with its moves. start: the day of the opening balance, '' without one; before: the payments and corrections from before it, which are not counted.
   byCode: every locked version that holds an article, the oldest first. */
function stmBook(rows){
  const all=t=>(rows||[]).filter(r=>r&&r.t===t),c=all('codes')[0]||{},since=c.of||{},of={},byCode=new Map(),pays=all('pay'),adjs=all('adj'),open=adjs.find(r=>r.id===c.open&&!r.back)||null,start=open?open.day:'';
  Object.keys(since).forEach(k=>{const g=stmIn(since,k,Infinity);if(g)of[k]=g;});
  const groups=all('group').map(g=>{
    const locked=g.locked||[],last=locked[locked.length-1]||null,ops=(g.draft||last||{}).ops||{},codes=Object.keys(of).filter(k=>of[k]===g.id).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
    locked.forEach(v=>v.codes.forEach(k=>{if(!byCode.has(k))byCode.set(k,[]);byCode.get(k).push(v);}));
    return{id:g.id,name:g.name,rev:g.rev,draft:g.draft||null,locked,last,ops,codes,state:!stmFull(ops)?'none':g.draft||codes.some(k=>!last.codes.includes(k))?'wait':'locked'};
  });
  byCode.forEach(l=>l.sort((a,b)=>a.at-b.at));
  return{groups,of,since,pays,adjs,open,start,before:pays.concat(adjs).filter(r=>!r.back&&r.day<start).sort((a,b)=>a.day.localeCompare(b.day)),byCode};
}
const stmGroupOf=(book,code)=>book.groups.find(g=>g.id===book.of[stmCode(code)])||null;
// The state of one article: in a group that waits for another article it is still locked itself.
function stmStateOf(book,code){const g=stmGroupOf(book,code);return!g?'none':g.state==='wait'&&!g.draft&&g.last.codes.includes(stmCode(code))?'locked':g.state;}
/* The version that counts for a lot that was first received at ms: the newest one of the group its article was in then, when it holds the article. None, or it has no rate for this lot: the first later one that
   holds the article and has. null: no rate yet. */
function stmRateOf(book,code,lot,ms){
  const c=stmCode(code),id=stmIn(book.since,c,ms),g=book.groups.find(x=>x.id===id),was=g&&g.locked.filter(v=>v.at<=ms).pop();
  return was&&was.codes.includes(c)&&stmSum(was.ops,lot)?was:(book.byCode.get(c)||[]).find(v=>v.at>ms&&stmSum(v.ops,lot))||null;
}
/* When a lot was first received: the moment its first receipt was written, whatever day it is for. One that was taken back is passed over only when nothing of the lot was stitched before that. So once a piece
   is stitched nothing written later changes the rate. */
function _stmFrom(log,lot){
  const first=log.find(e=>{
    const back=log.findIndex(x=>x.undo===e.id);
    return e.what==='in'&&e.lot===lot&&(back<0||log.slice(0,back).some(x=>x.what==='made'&&x.lot===lot));
  });
  return first?first.at:Infinity;
}

/* ── what was stitched: one line for each stitched entry of every PO, also one that was taken back (off: when) ──
   {po, lot, day, n (all pieces, the damaged ones too), bad, v (the version that counts, null: no rate yet), paisa (null with it), at (when it came into the accounts: written, or its rate locked), off} */
function stmLines(pos,book){
  const out=[];
  (pos||[]).forEach(po=>{
    const log=stcLog(po),made=log.filter(e=>e.what==='made');if(!made.length)return;
    const gone=new Map(log.filter(e=>e.undo).map(e=>[e.undo,e.at])),rate={};
    made.forEach(e=>{
      if(!(e.lot in rate))rate[e.lot]=stmRateOf(book,po.code,e.lot,_stmFrom(log,e.lot));
      const v=rate[e.lot],bad=stcSum(e.bad),n=stcSum(e.sizes)+bad,at=v?Math.max(e.at,v.at):e.at;
      out.push({po,lot:e.lot,day:e.day,n,bad,v,paisa:v?n*stmSum(v.ops,e.lot):null,at,off:gone.has(e.id)?Math.max(at,gone.get(e.id)):0});
    });
  });
  return out;
}

/* ── the ledger ── */
/* Everything that moves the balance, as {k:'work'|'pay'|'adj', day, paisa (plus: owed to stitching), at, off, x}. Before the day of the opening balance nothing counts: it is in that balance. */
function _stmMoves(lines,book){
  const own=(k,sign)=>r=>({k,day:r.day,paisa:sign*r.paisa,at:r.at,off:r.back?r.back.at:0,x:r});
  return lines.filter(l=>l.v).map(l=>({k:'work',day:l.day,paisa:l.paisa,at:l.at,off:l.off,x:l})).concat(book.pays.map(own('pay',-1)),book.adjs.map(own('adj',1))).filter(m=>m.day>=book.start&&(!m.x.open||m.off||m.x===book.open));
}
const _stmAdd=(a,l)=>l.reduce((s,m)=>s+m.paisa,a);
const _stmNo=(a,b)=>a.localeCompare(b,'en',{numeric:true});
/* One line for each PO, lot and week of these entries: {po, lot, week, day (the last one), n, bad, v, paisa}. */
function _stmWork(lines){
  const o=new Map();
  lines.forEach(l=>{
    const week=ppieceWeekStart(l.day),k=week+'|'+l.po.id+'|'+l.lot,r=o.get(k)||{k:'work',po:l.po,lot:l.lot,week,day:l.day,n:0,bad:0,v:l.v,paisa:l.v?0:null};
    r.n+=l.n;r.bad+=l.bad;if(l.v)r.paisa+=l.paisa;if(l.day>r.day)r.day=l.day;o.set(k,r);
  });
  return[...o.values()];
}
/* The ledger of span [from, to]: {opening, rows, late, known, earned, paid, corr, closing, none}.
   rows: {k:'work'|'pay'|'adj', day, paisa, bal, ...}, the oldest first, with the balance after each; work without a rate has paisa null and moves nothing. opening + earned - paid + corr = closing.
   late: what came in after `from` for days before it, each with its week; known: the balance as it was before that, so known + late = opening. none: {n, codes} pieces without a rate. */
function stmLedger(lines,book,span){
  const[from,to]=span,all=_stmMoves(lines,book),now=all.filter(m=>!m.off),open=book.open&&book.open.day>=from&&book.open.day<=to?book.open:null,key=m=>porDay(m);
  const opening=_stmAdd(open?open.paisa:0,now.filter(m=>m.day<from)),here=now.filter(m=>m.day>=from&&m.day<=to&&m.x!==open);
  const bare=lines.filter(l=>!l.v&&!l.off&&l.day>=book.start&&l.day>=from&&l.day<=to),rank={work:0,adj:1,pay:2};
  const rows=_stmWork(here.filter(m=>m.k==='work').map(m=>m.x).concat(bare)).concat(here.filter(m=>m.k!=='work').map(m=>({k:m.k,day:m.day,paisa:m.paisa,x:m.x})));
  rows.sort((a,b)=>a.day.localeCompare(b.day)||rank[a.k]-rank[b.k]||(a.po?_stmNo(a.po.id,b.po.id):a.x.at-b.x.at));
  let bal=opening;rows.forEach(r=>{r.bal=bal+=r.paisa||0;});
  const late=new Map(),sum=k=>_stmAdd(0,here.filter(m=>m.k===k));
  all.filter(m=>m.day<from).forEach(m=>{
    const sign=(key(m.at)>=from?1:0)-(m.off&&key(m.off)>=from?1:0);if(!sign)return;
    const k=m.k==='work'?ppieceWeekStart(m.day)+m.x.po.id+m.x.lot:m.x.id,r=late.get(k)||{k:m.k,week:ppieceWeekStart(m.day),po:m.x.po,lot:m.x.lot,x:m.x,n:0,paisa:0};
    r.n+=sign*(m.x.n||0);r.paisa+=sign*m.paisa;late.set(k,r);
  });
  const l=[...late.values()].filter(r=>r.paisa);
  return{from,to,opening,open,rows,late:l,known:opening-(open?open.paisa:0)-_stmAdd(0,l),earned:sum('work'),paid:-sum('pay')||0,corr:sum('adj'),closing:bal,none:_stmNone(bare)};
}
const _stmNone=l=>({n:l.reduce((a,x)=>a+x.n,0),codes:[...new Set(l.map(x=>stmCode(x.po.code)))].sort(_stmNo)});
/* Every week with something in it, and this week (now), the newest first: {from, to, now, earned, paid, corr, bal, none (pieces without a rate)}. */
function stmWeeks(lines,book,now){
  const o=new Map(),at=day=>{const from=ppieceWeekStart(day);if(!o.has(from))o.set(from,{from,to:ppieceWeekEnd(day),now:false,earned:0,paid:0,corr:0,open:0,bal:0,none:0});return o.get(from);};
  at(porDay(now)).now=true;
  _stmMoves(lines,book).filter(m=>!m.off).forEach(m=>{const w=at(m.day);if(m.k==='work')w.earned+=m.paisa;else if(m.k==='pay')w.paid-=m.paisa;else w[m.x.open?'open':'corr']+=m.paisa;});
  lines.forEach(l=>{if(!l.v&&!l.off&&l.day>=book.start)at(l.day).none+=l.n;});
  const l=[...o.values()].sort((a,b)=>a.from.localeCompare(b.from));let bal=0;
  l.forEach(w=>{w.bal=bal+=w.open+w.earned-w.paid+w.corr;});
  return l.reverse();
}
/* What each PO cost, the sewing and the labels apart: [{po, lot, n, bad, v, ops:{operation:paisa}, paisa, per, last}], the newest work first. span null: all days. */
function stmByPo(lines,span){
  const o=new Map();
  lines.filter(l=>!l.off&&_stcIn(l.day,span)).forEach(l=>{
    const k=l.po.id+'|'+l.lot,r=o.get(k)||{po:l.po,lot:l.lot,n:0,bad:0,v:l.v,ops:{},paisa:l.v?0:null,per:l.v?stmSum(l.v.ops,l.lot):null,last:''};
    r.n+=l.n;r.bad+=l.bad;if(l.day>r.last)r.last=l.day;if(l.v)r.paisa+=l.paisa;o.set(k,r);
  });
  return[...o.values()].map(r=>{if(r.v)stmOpsOf(r.v.ops,r.lot).forEach(k=>{r.ops[k]=r.n*r.v.ops[k];});return r;}).sort((a,b)=>b.last.localeCompare(a.last)||_stmNo(b.po.id,a.po.id)||b.lot.localeCompare(a.lot));
}

/* ── groups ── */
/* Articles without a group, by category and sub-category, the largest first: [{name, codes}]. arts: [{code, group, kind}] */
function stmSuggest(arts,book){
  const o=new Map();
  arts.filter(a=>!stmGroupOf(book,a.code)).forEach(a=>{const name=[...new Set([a.group,a.kind].filter(Boolean))].join(', ');if(!o.has(name))o.set(name,{name,codes:[]});o.get(name).codes.push(a.code);});
  return[...o.values()].sort((a,b)=>!a.name-!b.name||b.codes.length-a.codes.length||a.name.localeCompare(b.name));
}
/* The boxes of the rates -> {ops, bad:[operation], empty:[operation]}. q: {operation: text, or 0 for "Not used"} ; an empty box is no rate yet, and an operation added by name keeps its row. */
function stmReadOps(q){
  const ops={},bad=[],empty=STM_ALL.filter(k=>!(k in(q||{})));
  Object.keys(q||{}).forEach(k=>{
    if(q[k]===0){ops[k]=0;return;}
    if(!String(q[k]).trim()){empty.push(k);if(!STM_ALL.includes(k))ops[k]=null;return;}
    const p=stmPaisa(q[k]);if(p>0&&p<=STM_RATE_MAX)ops[k]=p;else bad.push(k);
  });
  return{ops,bad,empty};
}
/* Can this operation be added by name? '' or a key of js/ph-i18n.js. */
function stmOpWhy(name,have){
  const n=String(name||'').trim(),low=n.toLowerCase().replace(/\s+/g,'');
  return!n?'sta.no_op_name':[...STM_ALL,...have].some(k=>k.toLowerCase().replace(/\s+/g,'')===low)||/^__/.test(n)?'sta.no_op_twice':'';
}
/* Is a payment or a correction right? null or {key, p}. */
function stmEntryWhy(r,book,now){
  if(!Number.isInteger(r.paisa)||!r.paisa&&!r.open||Math.abs(r.paisa)>STM_MAX||r.t==='pay'&&r.paisa<0)return{key:'sta.no_amount'};
  if(!/^\d{4}-\d\d-\d\d$/.test(r.day||'')||r.day>porDay(now))return{key:'sta.no_day'};
  if(r.t==='pay'&&!['cash','bank'].includes(r.how))return{key:'sta.no_how'};
  if(r.t==='adj'&&!r.open&&!r.note)return{key:'sta.no_note'};
  if(r.open&&book.open)return{key:'sta.no_open_twice'};
  return!r.open&&r.day<book.start?{key:'sta.no_before_open',p:{day:_porDayShort(book.start)}}:null;
}

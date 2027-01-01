/* js/stitch-book.js: reads and saves the collection `stitch_book`, the rates and the money of Stitching. Prefix: stb. Loaded after js/stitch-money.js (the rules and the shape of the documents) and js/stitch-save.js.
   Read only when somebody who may see it opens Accounts (stbRead: the book and the POs) or the rates on a product's page (stbLoad: the book); only an answer of the server counts. Every save is one transaction,
   judged on the documents as they are then, and never waits for the internet; the screen keeps what was typed. No save is written to the activity log, which others can read. docs/claude/stitching-accounts.md. */

/* ── who: the stitching login and the managers; the test login looks (js/ph-data.js) ── */
const stbSees=()=>phCanStitch()||_phQaSelf();
const stbPays=()=>phCanStitch()&&phCanManage();
const stbOwns=()=>phIsOwner();

/* ── the book in memory, of one login ── */
const STB_KEEP=120000;                                                                // the accounts are read again when they are opened after this time
const _stb={};
function _stbMine(){const u=_phActor().u;if(_stb.u!==u)Object.assign(_stb,{u,rows:null,book:null,err:false,run:null,pos:null,at:0,all:null,no:false});return _stb;}
// null: not read yet (stbFailed says whether the read went wrong)
function stbBook(){const b=_stbMine();return b.rows&&(b.book=b.book||stmBook(b.rows));}
const stbFailed=()=>_stbMine().err;
/* Reads the book, once; again: also when it is here. -> true when it is here now. */
function stbLoad(again){
  const b=_stbMine();if(b.run)return b.run;
  if(!stbSees()||b.rows&&!again)return Promise.resolve(!!b.rows);
  const u=b.u,run=b.run=(async()=>{
    let rows=null;
    try{const s=await getDocs(collection(db,'stitch_book'));if(!(s.metadata&&s.metadata.fromCache))rows=s.docs.map(d=>Object.assign({},d.data(),{id:d.id}));}catch(e){console.warn('[stitching] accounts:',e&&(e.code||e.message));}
    if(_phActor().u!==u)return false;
    if(rows)Object.assign(b,{rows,book:null});
    Object.assign(b,{err:!rows,run:null});return!!rows;
  })();
  return run;
}
/* The accounts: the book and every new-style PO, both as the server has them now: {pos, at}, or null: no amount may be shown. stbWhy: 'busy', or 'no' when the last read failed. */
function stbMoney(){const b=_stbMine();return b.rows&&!b.err&&b.pos?{pos:b.pos,at:b.at}:null;}
const stbWhy=()=>{const b=_stbMine();return b.all?'busy':b.no?'no':'';};
/* Reads both; not when they are fresh and this page knows nothing newer. again: in any case. */
function stbRead(again){
  const b=_stbMine(),u=b.u,at=Date.now(),have=new Map((b.pos||[]).map(p=>[p.id,stcLog(p).length]));if(b.all)return b.all;
  if(!stbSees()||!again&&stbMoney()&&at-b.at<STB_KEEP&&!allPOs.some(p=>p.flow===2&&stcLog(p).length>(have.get(p.id)||0)))return Promise.resolve();
  return b.all=(async()=>{
    const[book,pos]=await Promise.all([stbLoad(true),gvdRead('pos',{where:[['flow','==',2]]})]);if(_phActor().u!==u)return;
    const ok=book&&pos.ok;Object.assign(b,{all:null,no:!ok,pos:ok?pos.rows:null,at});
  })();
}
function _stbPut(docs){const b=_stbMine();if(!b.rows)return;const ids=new Set(docs.map(d=>d.id));b.rows=b.rows.filter(r=>!ids.has(r.id)).concat(docs);b.book=null;}

const stbId=k=>k+'-'+Date.now().toString(36)+'-'+_phRand(6,'abcdefghjkmnpqrstuvwxyz23456789');
const _stbSame=(a,b)=>['day','paisa','how','note','open'].every(k=>(a[k]||'')===(b[k]||''));
const _stbNo=(key,p,code)=>_phRefuse(code||'refused',phI18nT(key,p,'en'),{key,p:p||{}});
const _stbMe=at=>{const a=_phActor();return{by:a.u,byName:a.name,at:at||Date.now()};};
/* One transaction. fn(read) gives the documents to write; read(id) is a fresh one or null, and this page gets it too. Never throws: {ok} or {ok:false, code, key, p}. 'stale': somebody else was quicker, the
   book is read again. 'unsure': the answer was lost, so it may be saved; the same id sent again is never a second one. */
async function _stbSave(may,fn){
  const no=(code,key)=>_phFail(code,phI18nT(key,{},'en'),{key,p:{}});
  if(!may)return no('forbidden','sta.no_right');
  if(_phOffline())return no('offline','sta.no_net');
  let docs,seen;
  try{
    await _phSilent(true,()=>runTransaction(db,async tx=>{
      const ref=id=>doc(db,'stitch_book',id);seen=[];
      docs=await fn(async id=>{const s=await tx.get(ref(id));if(!s.exists())return null;seen.push(Object.assign({},s.data(),{id}));return Object.assign({},s.data(),{id});});
      docs.forEach(d=>{const x=Object.assign({},d);delete x.id;tx.set(ref(d.id),x);});
    }));
    _stbPut(seen);_stbPut(docs);return{ok:true};
  }catch(e){
    const r=_phFromError(e);_stbPut(seen||[]);
    if(r.key){if(r.code==='stale')await stbLoad(true);return r;}
    return r.code==='permission'?no('permission','sta.no_rule'):no('unsure','sta.unsure');
  }
}

// The document `codes`, or a new one. Its map may be changed.
const _stbCodes=async read=>{const c=await read('codes')||{id:'codes',t:'codes',of:{},open:'',rev:0};return Object.assign(c,{of:Object.assign({},c.of)});};
/* A group as it is on the screen. x: {id, rev (0: a new one), name, ops, add:{CODE: the group it was in on the screen, or ''}, drop:[CODE]}. The new rates wait for a lock; the locked ones stay as they are. */
function stbSaveGroup(x){
  return _stbSave(phCanStitch(),async read=>{
    const[g,c]=[await read(x.id),await _stbCodes(read)],of=c.of,now=k=>stmIn(of,k,Infinity),name=String(x.name||'').trim().slice(0,80);
    if(!name)throw _stbNo('sta.no_name');
    const last=g&&g.locked[g.locked.length-1],same=last&&stmSame(last.ops,x.ops),shown=g&&(g.draft||last||{}).ops,add=Object.keys(x.add||{}).filter(k=>now(k)!==x.id),drop=(x.drop||[]).filter(k=>now(k)===x.id);
    if(g&&g.name===name&&stmSame(shown,x.ops)&&!add.length&&!drop.length)return[];      // saved before, only the answer was lost
    if((g?g.rev:0)!==x.rev)throw _stbNo('sta.stale',{who:g&&g.byName||'?'},'stale');
    for(const k of add)if(now(k)!==x.add[k]){const o=now(k)&&await read(now(k));throw _stbNo(o?'sta.in_other':'sta.moved',{code:k,group:o?o.name:''},'stale');}
    const me=_stbMe(),move=(k,g)=>{of[k]=(of[k]||[]).concat({g,at:me.at});};add.forEach(k=>move(k,x.id));drop.forEach(k=>move(k,''));
    const out=[{id:x.id,t:'group',name,draft:same?null:Object.assign({ops:x.ops},me),locked:g?g.locked:[],rev:x.rev+1,byName:me.byName}];
    return add.length||drop.length?out.concat(Object.assign(c,{rev:c.rev+1})):out;
  });
}
/* An owner locks the rates of a group as he saw them: one more version, for the articles that are in it. g: the group of stmBook */
function stbLock(g){
  const at=Date.now();
  return _stbSave(stbOwns(),async read=>{
    const[d,c]=[await read(g.id),await _stbCodes(read)],codes=Object.keys(c.of).filter(k=>stmIn(c.of,k,Infinity)===g.id).sort(),me=_stbMe(at);
    if(d&&d.locked.some(v=>v.at===at))return[];
    if(!d||d.rev!==g.rev||codes.join()!==g.codes.slice().sort().join())throw _stbNo('sta.stale',{who:d&&d.byName||'?'},'stale');
    const ops=(d.draft||d.locked[d.locked.length-1]||{}).ops;if(!stmFull(ops)||!codes.length)throw _stbNo('sta.no_full');
    return[Object.assign(d,{draft:null,locked:d.locked.concat(Object.assign({ops,codes},me)),rev:d.rev+1,byName:me.byName})];
  });
}
/* A payment or a correction. r: {id (made when the form was opened, so a second send is the same one), t, day, paisa, how, note, open}. 'was': this form was saved already, with other words or numbers. */
function stbEntry(r){
  return _stbSave(r.t==='pay'?stbPays():stbOwns(),async read=>{
    const had=await read(r.id),d=JSON.parse(JSON.stringify(Object.assign({},r,{note:String(r.note||'').trim().slice(0,300)},_stbMe())));
    if(had){if(_stbSame(had,d))return[];throw _stbNo('sta.was',{rs:stmRs(had.paisa),day:_porDayShort(had.day)},'was');}
    const c=await _stbCodes(read),o=c.open&&await read(c.open),open=o&&!o.back?o:null,bad=stmEntryWhy(d,{open,start:open?open.day:''},Date.now());if(bad)throw _stbNo(bad.key,bad.p);
    return d.open?[d,Object.assign(c,{open:d.id,rev:c.rev+1})]:[d];
  });
}
/* A payment or a correction is taken back with a reason; it stays in the book. */
function stbBack(r,why){
  return _stbSave(r.t==='pay'?stbPays():stbOwns(),async read=>{
    const d=await read(r.id),w=String(why||'').trim().slice(0,300);
    if(!w)throw _stbNo('stc.no_why');
    if(d.back)throw _stbNo('sta.back_already',{who:d.back.byName},'stale');
    return[Object.assign(d,{back:Object.assign(_stbMe(),{why:w})})];
  });
}

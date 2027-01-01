/* js/urgent-save.js: Urgent units, the reads and the saves. Prefix: urg. Loaded after js/urgent-core.js. Uses js/ph-write.js, js/ph-data.js, js/gvd-io.js and js/product-library.js, which every page has;
   it needs no list of POs and no file of Stitching. Nothing here throws. An answer that is a refusal is {ok:false, code, error (English), key, p (js/ph-i18n.js)}.

   READING (nothing is followed live: read when the screen opens, and when somebody presses Refresh)
     await urgLoad(force)       the open lines, at most URG_MAX, the oldest first, and for urgPlan those that arrived since the oldest of them was written. Not again within 5 minutes of a good read unless force. -> urgState()
     urgState()                 {lines: [...] or null (never read), err: '' or why the last read failed, more: there are open lines that did not fit, busy}. After a failed read the lines are the older ones.
     await urgLoadClosed()      {ok, lines}: those that arrived or were taken back, written in the last URG_DAYS days, the newest first.
     await urgPics(codes)       the pictures of articles you have none for, one read for each code, once. urgPic(code): its address, or ''.
   WHO   (the rules say the same)
     urgCanAdd()                may add lines and say "Arrived": Afnan, Ammar, Mustafa and the warehouse login. The test login never saves.
     urgCanBack(line)           may take this line back: who added it, and the three.
   ADDING   what is typed stays on this device, for each user, until it is saved
     urgDraft()                 {rows:[{id, code, name, units:'', sizes, poId}], due:'', note:''}. Change it and give it to urgDraftSet(d).
     urgRow(article)            a new row for an article that urgFind found. It makes the id of the line, before anything is sent: so sending it again can never add it twice.
     await plibArticlesLoad(), then urgFind(plibArticles().list, typed): the product list. It is kept on the device and only what changed since is read; every product once in 12 hours.
     await urgAdd()             saves the form: all its lines or none. {ok, n, was}: was: lines that an earlier try had saved with other numbers (they stay as they are: say so). Then the form is empty.
                                No internet: {ok:false, code:'offline'}, nothing is saved, the form stays. It is NOT sent later by itself.
                                The internet broke on the way: code 'unsure', it may be saved. The form and its ids stay, so saving again compares and never doubles.
   ENDING
     await urgClose(line, 'done')         the units arrived.
     await urgClose(line, 'back', why)    taken back, with a reason. */
const URG_MAX=200,URG_DAYS=60,URG_FRESH_MS=5*60000;
const _urg={lines:null,at:0,err:'',more:false,busy:null,pics:{},drafts:{}};
const _urgNo=(code,key,p)=>_phFail(code,phI18nT(key,p||{},'en'),{key,p:p||{}});

/* ── who. By role and by the check of Production Ops, no list of names ── */
const _urgBoss=()=>phCanManage(_phActor().u);
function urgCanAdd(){return !!session&&!(typeof qaCanLook==='function'&&qaCanLook())&&(session.role==='fulfillment'||_urgBoss());}
function urgCanBack(l){return urgCanAdd()&&(l.by===_phActor().u||_urgBoss());}

/* ── reading ── */
const urgState=()=>({lines:_urg.lines,err:_urg.err,more:_urg.more,busy:!!_urg.busy});
function urgLoad(force){
  if(_urg.busy)return _urg.busy;
  if(!force&&Date.now()-_urg.at<URG_FRESH_MS)return Promise.resolve(urgState());
  return _urg.busy=(async()=>{
    const r=await gvdRead('urgent_units',{where:[['open','==',true]],limit:URG_MAX+1});    // the id begins with the time, so these are the oldest
    const c=r.ok&&r.rows.length?await gvdRead('urgent_units',{where:[['done.at','>',Math.min(...r.rows.map(l=>l.at))]],orderBy:['done.at','desc'],limit:URG_MAX}):{ok:true,rows:[]};
    _urg.err=!r.ok?r.err:c.ok?'':c.err;_urg.at=_urg.err?0:Date.now();
    if(r.ok){_urg.lines=r.rows.slice(0,URG_MAX);_urg.more=r.rows.length>URG_MAX;if(c.ok)_urgCame=c.rows;}
    _urg.busy=null;return urgState();
  })();
}
async function urgLoadClosed(){
  const r=await gvdRead('urgent_units',{where:[['at','>=',Date.now()-URG_DAYS*864e5]],orderBy:['at','desc'],limit:URG_MAX});
  return{ok:r.ok,lines:(r.rows||[]).filter(l=>!l.open)};
}
const urgPic=code=>_urg.pics[code]||'';
async function urgPics(codes){
  await Promise.all([...new Set(codes)].filter(c=>c&&_urg.pics[c]===undefined).map(async c=>{
    _urg.pics[c]='';const r=await gvdRead('shopify_articles',{id:c});if(r.ok)_urg.pics[c]=r.rows[0]&&r.rows[0].image_url||'';else delete _urg.pics[c];
  }));
}

/* ── the form, kept on this device ── */
const _urgKey=()=>'groovy-urg-draft:'+_phActor().u;
function urgDraft(){
  const k=_urgKey();if(_urg.drafts[k])return _urg.drafts[k];
  let d=null;try{d=JSON.parse(localStorage.getItem(k));}catch(e){}
  return _urg.drafts[k]=d&&Array.isArray(d.rows)?d:{rows:[],due:'',note:''};
}
function urgDraftSet(d){_urg.drafts[_urgKey()]=d;try{localStorage.setItem(_urgKey(),JSON.stringify(d));}catch(e){}}   // a device that keeps nothing: it stays as long as the page is open
const urgRow=a=>({id:Date.now().toString(36)+_phRand(8,'abcdefghijklmnopqrstuvwxyz0123456789'),code:a.code,name:a.name,units:'',poId:''});

/* ── saving ── */
async function _urgTx(fn){
  if(!urgCanAdd())return _urgNo('forbidden','urg.no_right');
  if(_phOffline())return _urgNo('offline','urg.no_net');
  try{await _phSilent(true,()=>runTransaction(db,fn));return{ok:true};}
  catch(e){
    const r=_phFromError(e);if(r.key)return r;
    if(r.code==='permission')return _urgNo('permission','urg.no_rule');
    _urg.at=0;                                                                        // it may be saved: the next load looks
    return r.code==='offline'||_phOffline()||/network|failed to fetch/i.test(r.detail||'')?_urgNo('unsure','sta.unsure'):_urgNo('failed','urg.failed',{why:r.detail||r.error});
  }
}
const _urgPut=(id,data)=>{
  const l=Object.assign({id},data),put=list=>list.filter(x=>x.id!==id).concat(l);
  if(_urg.lines)_urg.lines=data.open?put(_urg.lines):_urg.lines.filter(x=>x.id!==id);
  if(data.done)_urgCame=put(_urgCame);
};
async function urgAdd(){
  const d=urgDraft(),m=urgMake(d,_phActor(),Date.now());if(m.key)return _urgNo('invalid',m.key,m.p);
  const same=(a,b)=>['code','units','poId','due','note'].every(k=>(a[k]||'')===(b[k]||''))&&Object.keys(Object.assign({},a.sizes,b.sizes)).every(z=>(a.sizes||{})[z]===(b.sizes||{})[z]);
  let had=[];
  const r=await _urgTx(async tx=>{
    const refs=m.lines.map(l=>doc(db,'urgent_units',l.id)),is=await Promise.all(refs.map(x=>tx.get(x)));
    had=is.map(s=>s.exists()?s.data():null);                                          // the answer of an earlier try was lost: it is saved already
    m.lines.forEach((l,i)=>{if(!had[i])tx.set(refs[i],l.data);});
  });
  if(!r.ok)return r;
  m.lines.forEach((l,i)=>_urgPut(l.id,had[i]||l.data));urgDraftSet({rows:[],due:'',note:''});
  return{ok:true,n:m.lines.length,was:had.filter((h,i)=>h&&!same(h,m.lines[i].data))};
}
async function urgClose(l,what,why){
  const a=_phActor(),said=String(why||'').trim().slice(0,200);let now=null;
  if(what==='back'&&!urgCanBack(l))return _urgNo('forbidden','urg.no_back');
  if(what==='back'&&!said)return _urgNo('invalid','urg.no_why');
  const r=await _urgTx(async tx=>{
    const ref=doc(db,'urgent_units',l.id),s=await tx.get(ref);now=s.exists()?s.data():null;
    if(!now)throw _phRefuse('missing','',_urgNo('missing','urg.gone'));
    if(!now.open){if(now[what]&&now[what].by===a.u)return;const x=now.done||now.back||{};throw _phRefuse('closed','',_urgNo('closed','urg.closed',{who:x.byName||x.by||'?'}));}
    const up={open:false,[what]:Object.assign({at:Date.now(),by:a.u,byName:a.name},what==='back'?{why:said}:{})};
    now=Object.assign({},now,up);tx.update(ref,up);
  });
  if(r.ok||r.code==='closed')_urgPut(l.id,now);
  return r;
}

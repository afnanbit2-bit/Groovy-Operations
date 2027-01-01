/* js/wh-receive.js: "From QC", the screen and the saves of the warehouse receiving. Prefix whi, like the rules it draws (js/wh-core.js). Loaded after js/scan-box.js, js/ph-write.js and js/ph-ui.js. The tab Urgent units is js/wh-urgent.js.
   One screen, two doors: a section of Umair's page (js/fulfillment.js, whiSectionHTML) and the tab Warehouse of Production Ops. whiRender(host, door) draws it into the element it is given.
   Umair's page holds no POs, so it reads the stock transfers of the last 90 days and then only their POs. Production Ops uses the POs in memory. Refresh reads this part only.
   A save is one transaction on one PO and adds one entry to po.whIn; nothing else on the PO is touched, no stock figure either. Umair may not write a history row, so the list is the log.
   No internet: the entry waits on this device (localStorage, one list for each user) and goes through the same transaction later. Its id is made before the first try, so two sends save once.
   docs/claude/warehouse-receiving.md */
const _WHI_DAYS=90,_WHI_TWICE_MS=300,_WHI_OLD_MS=10*60000;   // the same code within 0.3 s is one piece. Opened again after 10 minutes, Umair's page reads again
const _WHI_TABS=[['todo','To receive'],['urg','Urgent units'],['got','Received'],['diff','Differences'],['tu','For TU']];
const _whi={host:null,door:'',view:'todo',open:null,stn:'',q:'',msg:null,busy:false,saving:false,err:'',pos:new Map(),bars:{},ask:[],lastCode:'',lastAt:-1e9,keyAt:0,readAt:0,line:Promise.resolve(),more:false,range:'today',from:'',to:'',undo:'',why:''};

/* The job comes from the role and from the check that guards Production Ops, so a new name needs no change here. The test login passes that check to look, never to save. */
const whiJob=()=>typeof qaCanLook==='function'&&qaCanLook()||!session?'':session.role==='fulfillment'?'warehouse':phCanManage(session.u)?'boss':'';
const _whiWho=()=>Object.assign({},_phActor(),{job:whiJob()});
const whiCanSave=()=>whiMay(whiJob(),'in');
const whiCanSee=()=>whiCanSave()||typeof qaCanLook==='function'&&qaCanLook();   // the test login looks, every save refuses it

/* ── what this device keeps: the unsaved counts, and the entries that wait for the internet ── */
const _whiMem={};
function _whiKept(k,none){
  const key='groovy-whi-'+k+':'+_phActor().u;if(_whiMem[key])return _whiMem[key];
  let v=null;try{v=JSON.parse(localStorage.getItem(key)||'null');}catch(e){}
  return v&&typeof v==='object'&&Array.isArray(v)===Array.isArray(none)?v:none;
}
function _whiKeep(k,v){   // false: this device keeps nothing over a reload. The count goes on in memory
  const key='groovy-whi-'+k+':'+_phActor().u;
  try{localStorage.setItem(key,JSON.stringify(v));delete _whiMem[key];return true;}catch(e){_whiMem[key]=v;return false;}
}
const _whiKey=(fb,stn)=>fb+'|'+stn;
const _whiCount=(fb,stn)=>_whiKept('count',{})[_whiKey(fb,stn)]||whiFresh();
function _whiPut(fb,stn,c){
  const all=Object.assign({},_whiKept('count',{})),old=Date.now()-60*86400000;
  if(c)all[_whiKey(fb,stn)]=Object.assign({},c,{at:Date.now()});else delete all[_whiKey(fb,stn)];
  Object.keys(all).forEach(k=>{if(all[k].at<old)delete all[k];});
  if(!_whiKeep('count',all))_whiSay('warn','This device cannot keep the count. Do not close or reload before you save.');
}
const whiWaiting=()=>_whiKept('wait',[]);
const _whiDrop=n=>_whiKeep('wait',whiWaiting().filter(x=>x.n!==n));
const _whiWaitIn=stn=>whiWaiting().find(x=>x.e.what==='in'&&x.e.stn===stn)||null;

/* ── the saves: never throw, {ok, po} | {ok, kept} | {ok:false, code, error} ── */
async function _whiWrite(fb,e,now,seen){
  const a=_whiWho();let po=null;
  if(!whiMay(a.job,e.what==='tu'?'tu':'in'))return _phFail('forbidden','This account can only look.');
  if(_phOffline())return _phFail('offline','No connection.');
  try{
    await _phSilent(true,()=>runTransaction(db,async tx=>{
      const ref=doc(db,'pos',fb),s=await tx.get(ref);po=s.exists()?Object.assign({},s.data(),{fbKey:fb}):null;
      const r=whiAdd(po,e,a,now,seen);if(r.error)throw _phRefuse(r.code,r.error);
      if(r.same)return;                                                               // pressed twice, or the answer was lost: it is saved already
      po.whIn=r.list;tx.update(ref,{whIn:r.list});
    }));
    _whiHold(po);return{ok:true,po:po};
  }catch(x){const r=_phFromError(x);if(po&&r.code==='stale')_whiHold(po);return r;}    // the screen gets the newer PO
}
/* Save now, or keep it on this device until the internet is back. */
async function _whiTell(po,entry){
  const t=Date.now(),e=Object.assign({id:'W'+t.toString(36)+_phRand(5,'abcdefghjkmnpqrstuvwxyz23456789')},entry),r=await _whiWrite(po.fbKey,e,t);
  if(r.ok||r.code!=='offline')return r;
  if(!_whiKeep('wait',whiWaiting().concat({n:e.id,fb:po.fbKey,po:po.id,e:e,t:t,seen:_porList(po.whIn).length}))){_whiDrop(e.id);return _phFail('offline','No internet, and this device cannot keep it. Leave this page open and press Save again when the internet is back.');}
  _whiLater();return{ok:true,kept:true};
}
let _whiSending=null,_whiTimer=0;
function whiSend(){
  if(_whiSending)return _whiSending;
  _whiSending=(async()=>{
    const u=_phActor().u;let sent=0;
    for(const x of whiWaiting().filter(x=>!x.bad)){
      const r=await _whiWrite(x.fb,x.e,x.t,x.seen);if(_phActor().u!==u||r.code==='offline'||r.code==='failed')break;
      if(r.ok){sent++;_whiDrop(x.n);}else _whiKeep('wait',whiWaiting().map(y=>y.n===x.n?Object.assign({},y,{bad:r.error}):y));
    }
    return sent;
  })().catch(e=>{console.warn('[warehouse] sending failed:',e);return 0;}).then(n=>{_whiSending=null;_whiLater();if(n)_whiSay('ok',n===1?'The entry that waited is saved.':n+' entries that waited are saved.');_whiPaint();return n;});
  return _whiSending;
}
function _whiLater(){clearTimeout(_whiTimer);if(whiWaiting().some(x=>!x.bad))_whiTimer=setTimeout(whiSend,60000);}   // the browser does not always say that the internet is back

/* ── the POs ── */
const _whiPos=()=>_whi.door==='ops'?allPOs:[..._whi.pos.values()];
const _whiPo=fb=>_whiPos().find(p=>p&&p.fbKey===fb)||null;
function _whiHold(po){
  if(!po)return;_whi.pos.set(po.fbKey,po);
  const kept=_whiKept('count',{});whiState(po).batches.forEach(b=>{if(b.got&&kept[_whiKey(po.fbKey,b.stn)])_whiPut(po.fbKey,b.stn,null);});   // received: an old count never comes back into the boxes
  const i=(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).findIndex(p=>p&&p.fbKey===po.fbKey);
  if(i>=0)allPOs[i]=po;else if(_whi.door==='ops')allPOs.unshift(po);
}
/* One PO by its number, as the server has it now. Its document can have another name than its number, so the number is asked too. */
async function _whiGet(id){
  let po=await _ponLive(id);
  if(!po){const s=await getDocs(query(collection(db,'pos'),where('id','==',id)));if(s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');if(s.docs.length)po=Object.assign({},s.docs[0].data(),{fbKey:s.docs[0].id});}
  return po;
}
async function _whiRead(id){const po=await _whiGet(id);_whiHold(po);return po;}
async function whiRefresh(){
  if(_whi.busy)return;_whi.busy=true;_whi.err='';_whi.bars={};_whiPaint();
  try{
    const from=new Date(Math.max(Date.now()-_WHI_DAYS*86400000,porMs(WHI_FROM))).toISOString(),s=await getDocs(query(collection(db,'stock_transfers'),where('ts','>=',from)));
    if(s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');
    const ids=[...new Set(s.docs.map(d=>String(d.data().poId||'')).filter(Boolean))];
    await Promise.all(ids.map(_whiRead));_whi.readAt=Date.now();
  }catch(e){console.warn('[warehouse] reading failed:',e&&e.message);_whi.err=_phOffline()?'No internet. The list could not be read.':'The list could not be read.';}
  _whi.busy=false;_whiPaint();
}
/* The barcodes of one article, from its two product records. Read once until Refresh. {map, missing: a record could not be read} */
function _whiBarsOf(po){
  const code=String(po.code||'').trim().toUpperCase(),known=_whiKnown(po);if(!code)return Promise.resolve({map:new Map(),missing:false});
  const rd=c=>getDoc(doc(db,c,code)).then(s=>({d:s.exists()?s.data():null}),()=>({bad:true}));
  _whi.bars[code]=_whi.bars[code]||Promise.all([rd('shopify_articles'),rd('articles')]).then(l=>{const missing=l.some(x=>x.bad);if(missing)delete _whi.bars[code];return{l:l,missing:missing};});
  return _whi.bars[code].then(x=>({map:whiBars(x.l[0].d,x.l[1].d,known),missing:x.missing}));
}
const _whiKnown=po=>whiSizes([po.sizes,po.cutQty].flatMap(m=>Object.keys(m||{}).filter(z=>Number(m[z])>0)).concat((po.stockTransfers||[]).map(r=>r&&r.size).filter(Boolean)));

/* ── scanning ── */
const _whiSay=(kind,text)=>{_whi.msg=text?{kind:kind,text:text}:null;};
function _whiLoud(text){   // a piece that does not belong here: he looks at the clothes, not at the screen
  _whiSay('bad',text);
  try{const C=window.AudioContext||window.webkitAudioContext,c=_whi.audio=_whi.audio||new C();[0,.22].forEach(t=>{const o=c.createOscillator();o.type='square';o.frequency.value=220;o.connect(c.destination);o.start(c.currentTime+t);o.stop(c.currentTime+t+.15);});}catch(e){}
  try{navigator.vibrate([200,80,200]);}catch(e){}
}
/* The batch that is being counted now, or null. */
function _whiNow(){
  const po=_whi.open?_whiPo(_whi.open):null;if(!po)return null;
  const S=whiState(po),b=S.open.find(x=>x.stn===_whi.stn)||null;return b&&!_whiWaitIn(b.stn)?{po:po,S:S,b:b}:null;
}
/* A code from the box or from the scanner. One after the other: a fast scanner never overtakes a read. */
function whiTake(raw,at){
  const code=scbNormalise(raw);if(!code)return _whi.line;
  if(code===_whi.lastCode&&Math.abs(at-_whi.lastAt)<_WHI_TWICE_MS)return _whi.line;
  _whi.lastCode=code;_whi.lastAt=at;
  _whi.line=_whi.line.then(()=>_whiCode(code)).catch(e=>{console.warn('[warehouse] scan failed:',e);_whiSay('bad','That did not work. Scan it again.');}).then(_whiPaint);
  return _whi.line;
}
async function _whiCode(code){
  if(whuTakes())return whuScan(code);                                                  // the form of urgent units is open: the scan adds that article there
  const now=_whiNow(),stn=/^STN[-_ ]?0*(\d+)$/i.exec(code),id=phPoKey(code);
  if(stn)return _whiFind(_stnIdFor(parseInt(stn[1],10)),true);
  if(now&&!/^PO[-_ ]?\d+$/i.test(code))return _whiPieceScan(now,code);                  // plain digits are a barcode while a batch is open, and an article may begin with PO
  if(id&&!/^\d{6,}$/.test(code))return _whiFind(id,false);                             // six digits and more are a barcode, no PO number
  const l=_whiTodo(code);if(l.length===1)return _whiGo(l[0].po.fbKey,l[0].b.stn);
  _whi.q=l.length?code:'';_whiSay('warn',l.length?l.length+' batches fit. Pick one.':/^([A-Z]+\d+-|\d{6})/i.test(code)?`${code} is a piece. It was not counted. ${_whi.open&&whiState(_whiPo(_whi.open)).open.length>1?'First press the paper that is with it.':'First scan the PO or the STN paper.'}`:`No batch fits ${code}. Scan the PO or the STN paper.`);
}
async function _whiFind(id,isStn){
  let poId=id,po=null;
  try{
    if(isStn){
      const have=_whiPos().find(p=>p&&(p.stockTransfers||[]).some(r=>r&&r.transferId===id));
      if(have)poId=have.id;else{const s=await getDoc(doc(db,'stock_transfers',id));if(!s.exists()&&s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');if(!s.exists())return _whiLoud(id+' is not on file.');poId=String(s.data().poId||'');}
    }
    po=await _whiRead(poId);
  }catch(e){po=_whiPos().find(p=>p&&p.id===poId)||null;if(!po)return _whiSay('bad',`No internet, and ${id} is not in the list on this device.`);}
  if(!po)return _whiLoud(poId+' is not on file.');
  _whiGo(po.fbKey,isStn?id:'');
  const S=whiState(po),b=isStn&&S.batches.find(x=>x.stn===id);
  if(b&&b.before)_whiSay('warn',`${id} was sent before this screen was used. It is not counted here.`);
  else if(b&&b.got)_whiSay('warn',`${b.got.byName||b.got.by} received ${id} already: ${whiSum(b.pieces)} pieces.`);
  else if(!S.open.length)_whiSay('warn',S.any?`Nothing is waiting for ${po.id}. All its batches are received.`:`QC has sent nothing of ${po.id} since ${_porDayShort(WHI_FROM)}.`);
}
async function _whiPieceScan(now,code){
  if(!whiCanSave())return _whiSay('warn','This account can only look.');
  if(_whi.saving)return _whiLoud(`${code} was not counted: the count is being saved.`);
  const po=now.po,B=await _whiBarsOf(po),known=_whiKnown(po),l=whiPiece(B.map,po.code,known,code);
  if(!l.length)return B.missing?_whiLoud(`${code}: the barcodes of ${po.code} could not be read. It was not counted. Type the number for its size.`):_whiLoud(`${code} is not a piece of ${po.code}. It was not counted. Put it aside.`);
  if(l.length>1){_whi.ask.push({key:_whiKey(po.fbKey,now.b.stn),code:code,sizes:l});return _whiSay('');}
  _whiOne(po,now.b,l[0]);
}
function _whiOne(po,b,z){
  const c=whiOnPaper(_whiCount(po.fbKey,b.stn),b.sent);
  if(whiLocked(c,z))return _whiLoud(`${z} was right the first time. Count only ${c.again.join(', ')}.`);
  const n=Object.assign({},c,{scan:Object.assign({},c.scan,{[z]:(c.scan[z]||0)+1})});
  if(c.first&&c.again.indexOf(z)<0)n.again=c.again.concat(z);                          // a size nobody had seen the first time
  _whiPut(po.fbKey,b.stn,n);const t=whiOf(n,z),s=b.sent[z]||0;
  _whiSay(t>s?'warn':'ok',`${z}: ${t}${t>s?s?`, but ${s} were sent`:', but this size was not sent':` of ${s}`}`);
}

/* ── going from screen to screen ── */
const _whiPc=()=>typeof poFlowIsPc==='function'&&poFlowIsPc();
function _whiFocus(){const i=document.getElementById('whi-scan');if(i&&_whiPc())i.focus({preventScroll:true});}   // on a phone the keyboard would cover the list
function _whiGo(fb,stn){
  const S=whiState(_whiPo(fb)),was=_whi.open;
  if(!was){_whi.top=_porScroller(_whi.host).scrollTop;if(!(history.state&&history.state.whi))history.pushState({whi:1},'');}   // the browser's Back comes back to the lists
  Object.assign(_whi,{open:fb,stn:stn||(S.open.length===1?S.open[0].stn:''),q:'',undo:'',why:'',more:false,msg:null,ask:_whi.ask.filter(x=>x.key.indexOf(fb+'|')===0)});
  _whiPaint();_porScroller(_whi.host).scrollTop=0;_whiFocus();
}
function _whiLists(back){
  Object.assign(_whi,{open:null,stn:'',undo:'',ask:[]});_whiPaint();_porScroller(_whi.host).scrollTop=_whi.top||0;_whiFocus();
  if(!back&&history.state&&history.state.whi)history.back();
}

/* ── pressing ── */
async function _whiSave(){
  await _whi.line;                                                                     // pieces that were scanned before he pressed are counted first
  const now=_whiNow();if(!now||_whi.saving)return;
  const {po,b}=now,c=whiOnPaper(_whiCount(po.fbKey,b.stn),b.sent),r=whiStep(c,b.sent);
  if(_whi.ask.length)_whiSay('warn','First say which size the last piece is.');
  else if(r.go==='empty')_whiSay('warn','Count the pieces first: scan each piece, or type the number for each size.');
  else if(r.go==='miss')_whiSay('warn',`Count ${r.sizes.join(', ')} once more. Write 0 if there is none.`);
  else if(r.go==='again'){_whiPut(po.fbKey,b.stn,Object.assign({},c,r.count));_whi.why='';_whiSay('warn',`${r.sizes.join(', ')}: the count is not the same as QC sent. Count ${r.sizes.length>1?'these sizes':'this size'} once more.`);}
  else{
    _whi.saving=true;_whiPaint();
    const e={what:'in',stn:b.stn,sent:b.sent,sizes:r.sizes,scanned:r.scanned,typed:r.typed};if(r.first)e.first=r.first;if(r.first&&_whi.why.trim())e.why=_whi.why.trim().slice(0,200);
    const x=await _whiTell(po,e);_whi.saving=false;
    if(x.ok){
      _whiPut(po.fbKey,b.stn,null);_whi.why='';if(_whi.open===po.fbKey)_whiLists();
      if(x.kept)_whiSay('warn',`${b.stn}: no internet. The count is kept on this device and is not saved yet. It goes by itself when the internet is back.`);
      else{const S=whiState(x.po),d=S.batches.find(y=>y.stn===b.stn).diff,t=whiPieces(d);_whiSay(t?'warn':'ok',`${b.stn} of ${po.id} is saved: ${whiSum(r.sizes)} pieces${t?'. Not as sent: '+t:', as sent'}.${S.finished?' '+whiSums(x.po,S):''}`);}
    }else _whiSay('bad',`Not saved. ${x.error}${x.code==='stale'&&!_whiNow()?` You counted ${_whiPcs(whiSum(r.sizes))}.`:''}`);
    return _whiPaint();
  }
  _whiPaint();const n=r.sizes&&document.getElementById('whi-n-'+r.sizes[0]);if(n&&_whiPc())_whiFocus();else if(n)n.scrollIntoView({block:'center'});
}
const whiSums=(po,S)=>{const t=whiTable(po,S).rows,n=l=>{const r=t.find(x=>x.label===l);return r&&r.n||0;};
  return`${po.id} is finished: cut ${n('Cut')}, sent ${S.sent+S.before}, received ${S.received}${S.before?' and '+S.before+' before this screen':''}${n('B-stock')?', B-stock '+n('B-stock'):''}${S.short?', '+S.short+' short':''}${S.over?', '+S.over+' too many':''}.`;};
async function _whiDo(po,entry,said){
  if(_whi.saving)return;_whi.saving=true;_whiPaint();
  const x=await _whiTell(po,entry);_whi.saving=false;
  if(x.ok){Object.assign(_whi,{undo:'',why:''});_whiSay(x.kept?'warn':'ok',x.kept?'No internet. It is kept on this device and is not saved yet.':said);}else _whiSay('bad','Not saved. '+x.error);
  _whiPaint();
}
/* An entry that waited and was refused: the count comes back into the boxes, so nothing has to be counted again. */
async function _whiAgain(x){
  let po=_whiPo(x.fb);try{po=await _whiRead(x.po)||po;}catch(e){}
  if(!po)return _whiSay('bad','No internet. Try again later.');
  const e=x.e,b=e.what==='in'&&whiState(po).open.find(y=>y.stn===e.stn);
  if(b)_whiPut(x.fb,e.stn,{typed:Object.fromEntries(Object.entries(e.sizes).map(y=>[y[0],String(y[1])])),scan:{},first:null,again:[]});
  _whiDrop(x.n);_whiGo(x.fb,b?e.stn:'');if(!b&&e.what==='in')_whiSay('warn',`${e.stn} is not waiting any more. You had counted ${whiPieces(e.sizes).replace(/\+/g,'')}.`);_whiPaint();
}

/* ── the lists ── */
const _whiNum=n=>Number(n||0).toLocaleString('en-US'),_whiPcs=n=>_whiNum(n)+(n===1?' piece':' pieces'),_whiTime=ms=>_porMsTime(porMs(ms));
const _whiUrgent=po=>po.priority==='urgent'||typeof phMarkOf==='function'&&((phMarkOf(po.id)||{}).marks||{}).priority==='urgent';
const _whiAll=()=>_whiPos().filter(p=>p&&Array.isArray(p.stockTransfers)&&porStageOf(p)!=='cancelled').map(po=>({po:po,S:whiState(po)})).filter(x=>x.S.any);
function _whiMarks(){const o=whiUrgMarks(whuPlan(),_whiAll().flatMap(x=>x.S.open.map(b=>({po:x.po,b:b}))));return(po,b)=>o[po.id+'|'+b.stn]||[];}
function _whiTodo(q){   // urgent first, then the oldest. n: the marks of the urgent units (js/wh-urgent.js) that this batch could fill
  const w=String(q||'').toLowerCase().split(/\s+/).filter(Boolean);
  const M=_whiMarks();
  return _whiAll().flatMap(x=>x.S.open.map(b=>{const n=M(x.po,b);return{po:x.po,b:b,n:n,u:_whiUrgent(x.po)||n.length>0};})).filter(r=>{const t=[r.po.id,r.po.code,r.po.name,r.po.colour,r.b.stn].join(' ').toLowerCase();return w.every(k=>t.includes(k));}).sort((a,b)=>b.u-a.u||a.b.ms-b.b.ms);
}
const _whiGot=()=>_whiAll().flatMap(x=>x.S.batches.filter(b=>b.got&&!b.before).map(b=>({po:x.po,b:b,at:porMs(b.got.at)}))).sort((a,b)=>b.at-a.at);
const _whiDue=()=>_whiAll().filter(x=>Object.keys(x.S.tu.due).length||x.S.tu.kind==='unknown'&&x.S.received);
function _whiSpan(){
  const t=porDay(Date.now()),d=n=>porDay(porMs(t)-n*86400000);
  return _whi.range==='today'?[t,t]:_whi.range==='week'?[d(6),t]:_whi.range==='month'?[t.slice(0,8)+'01',t]:[_whi.from||WHI_FROM,_whi.to||t];
}

/* ── drawing. Stored text goes in as text, never as HTML ── */
const _whiEl=(tag,cls,kids,at)=>{const n=phEl(tag,cls,null,(Array.isArray(kids)?kids:[kids]).filter(k=>k!==undefined&&k!==null&&k!=='').map(k=>typeof k==='object'?k:document.createTextNode(String(k))));Object.keys(at||{}).forEach(k=>{if(at[k]!==undefined&&at[k]!==false)n.setAttribute(k,at[k]===true?'':at[k]);});return n;};
function _whiBtn(cls,text,fn,at){const b=_whiEl('button','whi-btn '+cls,text,Object.assign({type:'button'},at));if(at&&at.disabled)b.disabled=true;b.addEventListener('click',fn);return b;}
const _whiTag=(kind,text)=>_whiEl('span','whi-tag '+kind,text);
function _whiPic(po){const p=_whiEl('span','whi-pic',[]),src=_plibImg(po.imgFront,200);if(src){const i=document.createElement('img');i.src=src;i.alt='';i.loading='lazy';p.appendChild(i);}return p;}
const _whiName=po=>_whiEl('span','whi-name',[_whiEl('b','',po.name||'No name'),_whiEl('span','whi-mute',[po.code,po.colour].filter(Boolean).join(' · '))]);
const _whiNo=(po,stn)=>{const b=_whiEl('button','whi-no',po.id,{type:'button'});b.addEventListener('click',()=>_whiGo(po.fbKey,stn));return b;};
const _whiCell=(n,l)=>_whiEl('span','whi-num',[_whiEl('b','',n),l]);
const _whiDiff=d=>{const t=whiPieces(d);return t?_whiTag('bad',t):_whiTag('ok','As sent');};
const _whiList=(title,rows)=>_whiEl('section','whi-group',[_whiEl('h2','',title),_whiEl('ul','',rows)]);
const _whiEmpty=t=>_whiEl('p','whi-note',t);
function _whiTodoView(){
  const l=_whiTodo(_whi.q),t=porDay(Date.now());if(!l.length)return[_whiEmpty(_whi.q?'No batch fits that.':'Nothing to receive. When QC has sent a batch, press Refresh or scan its paper.')];
  return[_whiList(`Waiting (${l.length})`,l.map(r=>{
    const w=_whiWaitIn(r.b.stn),n=whiTotal(_whiCount(r.po.fbKey,r.b.stn)),d=porDaysBetween(r.b.ms,t);
    return _whiEl('li','whi-row'+(r.u?' urgent':''),[_whiPic(r.po),_whiEl('span','whi-id',[_whiNo(r.po,r.b.stn),_whiEl('span','whi-tags',[_whiUrgent(r.po)?_whiTag('bad','Urgent'):''].concat(r.n.map(whuTag),[w?_whiTag('warn','Not saved yet, waits for the internet'):n?_whiTag('warn',n+' counted, not saved'):'']))]),_whiName(r.po),
      _whiEl('span','whi-nums',[_whiCell(r.b.stn,'Paper'),_whiCell(_whiNum(r.b.n),'Pieces'),_whiCell(d>0?d:'Today',d>0?d===1?'day waiting':'days waiting':'came')]),_whiBtn(w?'':'key',w?'Open':whiCanSave()?n?'Go on':'Count':'Open',()=>_whiGo(r.po.fbKey,r.b.stn))]);
  }))];
}
function _whiRangeBar(){
  const pick=(id,t)=>_whiBtn('whi-tog',t,()=>{_whi.range=id;_whiPaint();},{'aria-pressed':String(_whi.range===id),id:'whi-r-'+id}),today=porDay(Date.now());
  const date=(k,l)=>{const i=_whiEl('input','whi-in',[],{type:'date',id:'whi-'+k,min:WHI_FROM,max:today});i.value=_whi[k];i.onchange=()=>{_whi[k]=i.value;_whiPaint();};return _whiEl('label','whi-date',[l,i]);};
  return _whiEl('div','whi-bar',[pick('today','Today'),pick('week','7 days'),pick('month','This month'),pick('dates','Dates')].concat(_whi.range==='dates'?[date('from','From'),date('to','To')]:[]));
}
function _whiGotView(){
  const s=_whiSpan(),l=_whiGot().filter(r=>{const d=porDay(r.at);return d>=s[0]&&d<=s[1];}),days=[...new Set(l.map(r=>porDay(r.at)))];
  return[_whiRangeBar()].concat(days.length?days.map(d=>{
    const x=l.filter(r=>porDay(r.at)===d);
    return _whiList(`${_porDayShort(d)}: ${x.length} ${x.length===1?'batch':'batches'}, ${_whiPcs(x.reduce((t,r)=>t+whiSum(r.b.pieces),0))}`,x.map(r=>_whiEl('li','whi-row',[_whiPic(r.po),_whiEl('span','whi-id',[_whiNo(r.po,''),_whiEl('span','whi-tags',[_whiDiff(r.b.diff)])]),_whiName(r.po),
      _whiEl('span','whi-nums',[_whiCell(r.b.stn,'Paper'),_whiCell(_whiNum(r.b.n),'Sent'),_whiCell(_whiNum(whiSum(r.b.pieces)),'Received')]),
      _whiEl('span','whi-acts',[_whiEl('span','whi-mute',`${_whiTime(r.at)}, ${r.b.got.byName||r.b.got.by}`),_whiMayBack(r.b.got)?_whiBtn('quiet','Take back',()=>{_whiGo(r.po.fbKey,'');_whiBack(r.b.got.id);}):''])])));
  }):[_whiEmpty('Nothing received in these days.')]);
}
const _whiTableOf=(cls,head,rows)=>_whiEl('table','whi-table '+cls,[_whiEl('thead','',_whiEl('tr','',head.map((h,i)=>_whiEl('th',i?'n':'',h,{scope:'col'})))),_whiEl('tbody','',rows.map(r=>_whiEl('tr',r.cls||'',r.c.map((x,i)=>_whiEl(i?'td':'th',i?'n':'',x,i?{}:{scope:'row'})))))]);
const _whiSign=n=>n>0?'+'+n:String(n);
function _whiDiffView(){
  const l=_whiGot().filter(r=>Object.keys(r.b.diff).length);if(!l.length)return[_whiEmpty('No differences. Every batch was as sent.')];
  return[_whiEl('div','whi-cards',l.map(r=>{
    const g=r.b.got,f=g.first||null,z=whiSizes(Object.keys(r.b.diff));
    return _whiEl('section','whi-panel',[_whiEl('div','whi-line',[_whiPic(r.po),_whiEl('div','whi-id',[_whiNo(r.po,''),_whiName(r.po),_whiEl('span','whi-mute',`${r.b.stn}, ${_whiTime(r.at)}, ${g.byName||g.by}`)])]),
      _whiTableOf('',['Size','Sent','First count','Second count','Difference'],z.map(k=>({c:[k,r.b.sent[k]||0,f?f[k]===undefined?'-':f[k]:'-',r.b.pieces[k]||0,_whiEl('b','',_whiSign(r.b.diff[k]))]}))),g.why?_whiEl('p','','Why: '+g.why):''].concat(_whiChanged(r.b)?_whiEl('p','whi-note warn','QC changed this batch after it was received.'):[]));
  }))];
}
const _whiChanged=b=>JSON.stringify(_whiTrim(_whiMap(b.got.sent)))!==JSON.stringify(b.sent);
function _whiTuView(){
  const l=_whiDue(),due=l.filter(x=>x.S.tu.kind!=='unknown'),not=l.filter(x=>x.S.tu.kind==='unknown'),boss=whiMay(whiJob(),'tu'),out=[];
  out.push(_whiEl('p','whi-mute','Tradeunleashed (TU) writes the stock. '+(boss?'Correct these pieces there, then press Done in TU.':'Afnan, Ammar or Mustafa correct these pieces there. You have nothing to do here.')));
  if(!due.length)out.push(_whiEmpty('Nothing to correct in TU.'));
  else out.push(_whiEl('div','whi-cards',due.map(x=>{
    const d=x.S.tu.due,plus=Object.values(d).some(n=>n>0),minus=Object.values(d).some(n=>n<0),w=whiWaiting().find(y=>y.fb===x.po.fbKey&&y.e.what==='tu');
    return _whiEl('section','whi-panel',[_whiEl('div','whi-line',[_whiPic(x.po),_whiEl('div','whi-id',[_whiNo(x.po,''),_whiName(x.po)])]),
      _whiEl('p','',_whiEl('b','',plus&&minus?'Add and take off in TU':minus?'Take off in TU':'Add in TU')),_whiEl('p','whi-dues',whiSizes(Object.keys(d)).map(z=>_whiEl('span','whi-due',[z,_whiEl('b','',_whiSign(d[z]))]))),
      _whiEl('p','whi-mute',x.S.tu.kind==='add'?'Received and not in TU yet. This PO was not put on Shopify early.':'This PO was put on Shopify early, for overselling. It is finished, and this is what came more or less than ordered.'),
      w?_whiTag('warn','Not saved yet, waits for the internet'):boss?_whiBtn('key','Done in TU',()=>_whiDo(x.po,{what:'tu',sizes:d},`${x.po.id}: marked as done in TU.`),{disabled:_whi.saving}):'']);
  })));
  if(not.length)out.push(_whiList(`Not known (${not.length})`,not.map(x=>_whiEl('li','whi-row plain',[_whiPic(x.po),_whiNo(x.po,''),_whiName(x.po),_whiEl('span','whi-mute',`${_whiPcs(x.S.received)} received. The PO does not say if it was put on Shopify early.`)]))));
  return out;
}

/* ── one PO ── */
const _whiMayBack=e=>whiMayUndo(e,_whiWho(),Date.now());
function _whiBack(id){_whi.undo=id;_whi.why='';_whiPaint();const i=document.getElementById('whi-why');if(i){i.focus();if(i.scrollIntoView)i.scrollIntoView({block:'center'});}}
function _whiInput(id,cls,at){const i=_whiEl('input','whi-in '+cls,[],Object.assign({id:id,type:'text',autocomplete:'off'},at));return i;}
function _whiCountPanel(po,b){
  const c=whiOnPaper(_whiCount(po.fbKey,b.stn),b.sent),known=_whiKnown(po),shown=whiSizes(Object.keys(b.sent).concat(whiCounted(c),c.again)),rest=known.filter(z=>shown.indexOf(z)<0),A=_whi.ask[0];
  const next=i=>{const l=[...document.querySelectorAll('.whi-box input')].filter(x=>!x.disabled),n=l[l.indexOf(i)+1];if(n){n.focus();n.select();}else document.getElementById('whi-save').focus();};
  const box=z=>{
    const lock=whiLocked(c,z),i=_whiInput('whi-n-'+z,'n',{inputmode:'numeric',maxlength:5,'aria-label':`${z}, pieces counted`,placeholder:c.again.indexOf(z)>=0?'Again':''});
    i.value=whiTouched(c,z)?String(whiOf(c,z)):'';if(lock||_whi.saving)i.disabled=true;
    i.oninput=()=>{const v=i.value.replace(/\D/g,'').slice(0,5),d=_whiCount(po.fbKey,b.stn),s=Object.assign({},d.scan);if(i.value!==v)i.value=v;delete s[z];_whiPut(po.fbKey,b.stn,Object.assign({},d,{typed:Object.assign({},d.typed,{[z]:v}),scan:s}));_whiSums(po,b);};
    i.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();next(i);}};
    return _whiEl('label','whi-box'+(c.again.indexOf(z)>=0?' whi-twice':''),[_whiEl('b','',z),i,_whiEl('span','whi-mute',lock?'Correct':`of ${b.sent[z]||0}`)]);
  };
  const kids=[_whiEl('div','whi-line',[_whiEl('h2','',`Count ${b.stn}`),_whiEl('span','whi-mute',`Sent ${_whiTime(b.ms)}${b.by?' by '+b.by:''}`)]),
    _whiEl('p','whi-big',[_whiEl('b','',_whiNum(whiTotal(c)),{id:'whi-total'}),` of ${_whiNum(b.n)} counted`])];
  if(c.first)kids.push(_whiEl('p','whi-note warn',`Count ${c.again.join(', ')} once more. After that, what you counted is saved.`));
  if(A)kids.push(_whiEl('div','whi-note warn',[`The barcode ${A.code} is on ${A.sizes.length} sizes. Which one is this piece?`].concat(A.sizes.map(z=>_whiBtn('key',z,()=>{_whi.ask.shift();_whiOne(po,b,z);_whiPaint();_whiFocus();})))));
  kids.push(_whiEl('div','whi-boxes',shown.map(box)));
  if(rest.length)kids.push(_whi.more?_whiEl('div','whi-bar',[_whiEl('span','whi-mute','A size that is not on the paper:')].concat(rest.map(z=>_whiBtn('',z,()=>{const d=_whiCount(po.fbKey,b.stn);_whi.more=false;_whiPut(po.fbKey,b.stn,Object.assign({},d,{typed:Object.assign({},d.typed,{[z]:'0'}),again:d.first?d.again.concat(z):d.again}));_whiPaint();const i=document.getElementById('whi-n-'+z);if(i){i.focus();i.select();}})))):_whiBtn('quiet start','Another size',()=>{_whi.more=true;_whiPaint();}));
  if(c.first){const w=_whiInput('whi-reason','',{maxlength:200,placeholder:'If you know, write it'});w.value=_whi.why;w.oninput=()=>{_whi.why=w.value;};kids.push(_whiEl('label','whi-date',['Why is it different?',w]));}
  kids.push(_whiBtn('key go',_whi.saving?'Saving':_whiSaveText(c),_whiSave,{id:'whi-save',disabled:_whi.saving}));
  return _whiEl('section','whi-panel count',kids);
}
const _whiSaveText=c=>`Save: ${_whiPcs(whiTotal(c))} received`;
function _whiSums(po,b){   // while he types only the sum changes, so the cursor stays
  const c=_whiCount(po.fbKey,b.stn),t=document.getElementById('whi-total'),s=document.getElementById('whi-save');if(t)t.textContent=_whiNum(whiTotal(c));if(s)s.textContent=_whiSaveText(c);
}
function _whiPoView(po){
  const S=whiState(po),b=S.open.find(x=>x.stn===_whi.stn)||null,w=b&&_whiWaitIn(b.stn),out=[],t=whiTable(po,S),waits=whiWaits(S);
  const need=b?_whiMarks()(po,b):[];
  out.push(_whiEl('div','whi-head',[_whiPic(po),_whiEl('div','',[_whiEl('h1','',po.id),_whiName(po),_whiEl('span','whi-tags',[_whiUrgent(po)?_whiTag('bad','Urgent'):''].concat(need.map(whuTag),[S.any&&S.finished?_whiTag('ok','Finished'):'',po.oversell===true?_whiTag('','On Shopify early, for overselling'):'']))]),_whiEl('div','whi-acts',_whiBtn('','Back to the list',()=>_whiLists()))]));
  if(S.open.length>1)out.push(_whiEl('section','whi-panel',[_whiEl('h2','',b?`${S.open.length} batches wait. You count ${b.stn}`:`${S.open.length} batches wait. Which paper is with these pieces?`),_whiEl('div','whi-bar',S.open.map(x=>_whiBtn('whi-tog',`${x.stn}, ${_whiPcs(x.n)}, ${_porMsDay(x.ms)}`,()=>{if(_whi.ask.length)return;Object.assign(_whi,{stn:x.stn,more:false,msg:null});_whiPaint();_whiFocus();},{'aria-pressed':String(x===b)})))]));
  if(w)out.push(_whiEl('p','whi-note warn',`${b.stn}: ${_whiPcs(whiSum(w.e.sizes))} counted. ${w.bad?'Not saved.':'Not saved yet, it waits for the internet.'}`));
  else if(b&&whiCanSave())out.push(_whiCountPanel(po,b));
  else if(b)out.push(_whiEl('p','whi-note',`${b.stn} waits to be counted: ${whiPieces(b.sent).replace(/\+/g,'')}.`));
  if(S.any)out.push(S.finished?_whiEl('p','whi-note ok',whiSums(po,S)):_whiEl('div','whi-note',[_whiEl('b','','Not finished yet.'),_whiEl('span','',waits.join('. ')+'.')]));
  if(t.sizes.length)out.push(_whiEl('section','whi-group',[_whiEl('h2','','Pieces by size'),_whiTableOf('sum',['Size'].concat(t.rows.map(r=>r.label)),t.sizes.map(z=>({c:[z].concat(t.rows.map(r=>r.by?(r.sign?_whiSign:String)(r.by[z]||0):'-'))})).concat({cls:'all',c:['Total'].concat(t.rows.map(r=>r.n===null?'-':(r.sign?_whiSign:String)(r.n)))}))]));
  const log=(Array.isArray(po.whIn)?po.whIn:[]).filter(Boolean);
  if(log.length)out.push(_whiEl('section','whi-panel',[_whiEl('h2','','What was written')].concat(log.slice().reverse().map(e=>_whiLogRow(po,e,log)))));
  return out;
}
function _whiLogRow(po,e,log){
  const back=log.find(x=>x.what==='undo'&&x.undo===e.id),of=e.what==='undo'&&log.find(x=>x.id===e.undo),t=e.what==='in'?`${e.stn}: received ${_whiPcs(whiSum(e.sizes))}`:e.what==='tu'?`Done in TU: ${whiPieces(e.sizes)}`:`Taken back: ${of?of.what==='tu'?'the TU mark':of.stn:''}`,ask=_whi.undo===e.id&&!back;
  const kids=[_whiEl('span','',[_whiEl('b','',t),_whiEl('span','whi-mute',`${_whiTime(e.at)}, ${e.byName||e.by}${e.why?'. '+e.why:''}${e.first?'. Counted twice':''}${back?'. Taken back':''}`)])];
  if(!back&&e.what!=='undo'&&!ask&&_whiMayBack(e)&&!whiWaiting().some(x=>x.e.undo===e.id))kids.push(_whiBtn('quiet','Take back',()=>_whiBack(e.id)));
  if(ask){
    const i=_whiInput('whi-why','',{maxlength:200,placeholder:'Why? For example: wrong size typed','aria-label':'Why is it taken back'}),go=()=>{if(!_whi.why.trim()){_whiSay('warn','Write why it is taken back.');_whiPaint();const n=document.getElementById('whi-why');if(n)n.focus();return;}return _whiDo(po,{what:'undo',undo:e.id,why:_whi.why.trim().slice(0,200)},`Taken back. ${e.what==='in'?e.stn+' waits to be counted again.':'The pieces are due in TU again.'}`);};
    i.value=_whi.why;i.oninput=()=>{_whi.why=i.value;};i.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();go();}};
    kids.push(_whiEl('div','whi-bar',[i,_whiBtn('bad','Take it back',go,{disabled:_whi.saving}),_whiBtn('','No',()=>{_whi.undo='';_whiPaint();})]));
  }
  return _whiEl('div','whi-log'+(back?' gone':''),kids);
}

/* ── the page ── */
const _whiScan=scbBox({id:'whi-scan',get:()=>_whi.q,set:v=>{_whi.q=v;},on:()=>true,go:()=>{const q=_whi.q,i=document.getElementById('whi-scan');_whiScan.reset();const at=_whi.keyAt||performance.now();_whi.keyAt=0;_whi.q='';if(i)i.value='';return whiTake(q,at);}});
function _whiSaidNodes(){
  const l=[],W=whiWaiting(),n=W.filter(x=>!x.bad).length;
  if(_whi.msg)l.push(_whiEl('p','whi-note '+_whi.msg.kind,_whi.msg.text));
  if(n)l.push(_whiEl('div','whi-note warn',[_whiEl('span','',`Not saved yet: ${n} ${n===1?'entry waits':'entries wait'} on this device for the internet.`),_whiBtn('quiet','Send now',()=>whiSend())]));
  W.filter(x=>x.bad).forEach(x=>l.push(_whiEl('div','whi-note bad',[_whiEl('span','',`${x.e.stn?x.e.stn+' of ':''}${x.po}: not saved. ${x.bad}`),_whiBtn('quiet','Look again',()=>_whiAgain(x).then(_whiPaint)),_whiBtn('quiet','Forget mine',()=>{_whiDrop(x.n);_whiPaint();})])));
  if(_whi.err)l.push(_whiEl('div','whi-note bad',[_whiEl('span','',_whi.err),_whiBtn('quiet','Try again',whiRefresh)]));
  return l;
}
/* Everything under the scan box. The box itself is never drawn again while somebody uses it; the cursor in another box stays where it was. */
function _whiPaint(){
  const body=document.getElementById('whi-body');if(!body)return;
  const put=(id,l)=>{const n=phClear(document.getElementById(id));l.forEach(x=>{if(x)n.appendChild(x);});},f=document.activeElement,id=f&&f.id||'',i=document.getElementById('whi-scan'),ref=document.getElementById('whi-refresh');
  const po=_whi.open?_whiPo(_whi.open):null;if(_whi.open&&!po)_whi.open=null;
  if(i&&i.value!==_whi.q)i.value=_whi.q;
  ref.disabled=_whi.busy;ref.textContent=_whi.busy?'Reading':'Refresh';
  put('whi-said',_whiSaidNodes());
  const ops=_whi.door==='ops',wait=ops?_posLoadAt===null&&!allPOs.length:!_whi.readAt&&!_whiPos().length;
  if(wait||ops&&!allPOs.length&&(_posLoadFailed||[]).indexOf('pos')>=0){put('whi-tabs',[]);put('whi-body',po?_whiPoView(po):wait&&!_whi.err?[_whiEl('p','whi-mute','Reading the batches')]:wait?[]:[_whiEl('p','whi-note bad','The POs could not be read. Press Refresh.')]);return;}
  if(po)put('whi-tabs',[]);
  else{
    const n={todo:_whiTodo('').length,urg:whuCount(),diff:_whiGot().filter(r=>Object.keys(r.b.diff).length).length,got:_whiGot().filter(r=>porDay(r.at)===porDay(Date.now())).length,tu:_whiDue().filter(x=>x.S.tu.kind!=='unknown').length};
    put('whi-tabs',_WHI_TABS.map(t=>_whiBtn('whi-tog',[t[1],_whiEl('span','whi-count',n[t[0]])],()=>{Object.assign(_whi,{view:t[0],msg:null,q:''});_whiPaint();},{'aria-pressed':String(_whi.view===t[0]),id:'whi-t-'+t[0]})));
  }
  put('whi-body',po?_whiPoView(po):{todo:_whiTodoView,urg:whuView,got:_whiGotView,diff:_whiDiffView,tu:_whiTuView}[_whi.view]());
  const b=id&&id!=='whi-scan'&&document.getElementById(id);if(b&&b!==document.activeElement&&b.focus)b.focus({preventScroll:true});
}
function whiRender(host,door){
  _whi.host=host;if(_whi.door!==door)Object.assign(_whi,{door:door,open:null,msg:null});
  if(!whiCanSee()){phClear(host).appendChild(_whiEl('div','empty','This part is for the warehouse.'));return;}
  const i=_whiInput('whi-scan','',{enterkeyhint:'go',placeholder:'Scan PO, STN or piece','aria-label':'Scan the PO, the STN paper or a piece'});
  i.value=_whi.q;i.oninput=()=>{_whiScan.input(i);if(!_whi.open&&!whuTakes()){_whi.view='todo';_whiPaint();}};
  i.onkeydown=ev=>{_whi.keyAt=ev.timeStamp||performance.now();_whiScan.key(ev,i);};i.onblur=()=>_whiScan.cancel();
  phClear(host).appendChild(_whiEl('div','whi grvy-studio whi-'+door,[_whiEl('div','whi-top',[i,_whiBtn('','Refresh',()=>{whuLoad(true);return whiRefresh();},{id:'whi-refresh'}),_whiEl('div','whi-said',[],{id:'whi-said',role:'status'})]),_whiEl('div','whi-tabs',[],{id:'whi-tabs',role:'group','aria-label':'Which list'}),_whiEl('div','whi-body',[],{id:'whi-body'})]));
  _whiPaint();if(!_whiTyping())_whiFocus();
  if(door==='page'&&Date.now()-_whi.readAt>_WHI_OLD_MS&&!_whi.busy)whiRefresh();
  whuLoad();
  if(whiWaiting().some(x=>!x.bad))whiSend();
}
function whiSectionHTML(){setTimeout(()=>{const h=document.getElementById('whi-host');if(h)whiRender(h,'page');},0);return'<div id="whi-host"></div>';}

const _whiOn=()=>!!document.getElementById('whi-body');
const _whiTyping=()=>/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||'');
if(typeof phRegisterTab==='function'){
  phRegisterTab('warehouse',{label:'Warehouse',lkey:'shell.tab_warehouse',short:'Wh',roles:PH_ROLE_MANAGE,render:host=>whiRender(host,'ops')});
  phAddEscapeGuard(()=>{if(!_whi.open||!_whiOn())return false;_whiLists();return true;});
}
window.addEventListener('popstate',()=>{if(_whi.open&&_whiOn())_whiLists(true);});
window.addEventListener('online',()=>{if(whiWaiting().some(x=>!x.bad))whiSend();});
/* A scanner types wherever the page is: with no field in use the key goes to the scan box, and a scan into a number box is taken out of it again (js/scan-box.js). */
document.addEventListener('keydown',ev=>{
  const i=document.getElementById('whi-scan');
  if(i&&!_whiTyping()&&ev.key&&ev.key.length===1&&ev.key!==' '&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey)i.focus();
});
scbCatch({takes:(code,el)=>_whiOn()&&!!(el&&el.closest&&el.closest('.whi')),go:code=>whiTake(code,performance.now())});

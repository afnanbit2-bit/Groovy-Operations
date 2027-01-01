/* js/returns-desk.js: "Returns by scan", the screen and its saves. Prefix rtd, like its rules (js/rtd-core.js). It takes the place of today's Returns section when RTD_ON is true.
   Receiving a box is today's engine (js/warehouse-returns.js: wrtScan, wrtSave, wrtVoid and their records), called and not copied. New here: the check of every piece, the boxes nobody
   has checked, what to add in Tradeunleashed (TU), damaged pieces and QC's answer about them, Bridge boxes, and parcels that never arrived. This screen changes no stock.
   Reads when it opens: the Project Denim registry and the newest 200 receipts, as today; the checks of those receipts; the two small lists (due in TU, waiting for QC). Every tab reads the rest itself.
   A save is one transaction. A check that is not saved stays on this device; without internet a pressed Save waits here and goes by itself, and its id makes two sends save once.
   docs/claude/warehouse-fulfilment.md, "Returns by scan" */
const RTD_ON=false;   // false: today's Returns screen, unchanged
const _RTD_COL='return_checks',_RTD_LIST=300,_RTD_BACK=600,_RTD_PAGE=50,_RTD_TWICE_MS=300,_RTD_OLD_MS=5*60000;
const _RTD_TABS=[['scan','Scan and check','Scan'],['todo','To check','To check'],['back','On the way back','Coming'],['tu','For TU','For TU'],['bad','Damaged','Damaged'],['past','History','History']];
const _rtdNew=()=>({tab:'scan',box:null,msg:null,ck:new Map(),loaded:{},err:{},busy:{},at:{},full:{},older:[],olderEnd:false,back:null,range:'today',from:'',to:'',q:{},shown:{},ask:null,act:'',why:'',mark:'',saving:false,line:Promise.resolve(),q0:'',last:'',lastAt:-1e9,keyAt:0,card:0,fresh:'',M:null,audio:null,top:0,mine:{}});
let _rtd=_rtdNew();

const rtdOn=()=>RTD_ON===true;
const _rtdMe=()=>({u:_wrtU(),name:(typeof session!=='undefined'&&session&&session.name)||_wrtU(),wh:rtdCanSave(),qc:rtdCanQc()});
const rtdCanSave=()=>wrtCanSee();                                                     // who receives today. In the rules: isFulfil or isProdOpsManager
const rtdCanQc=()=>typeof qcdCan==='function'&&qcdCan('disposition-record')===true;   // who records what QC decides today. In the rules: isQcOps
const _rtdLook=()=>typeof qaCanLook==='function'&&qaCanLook();   // the test login looks, every save refuses it
const rtdCanSee=()=>rtdCanSave()||_rtdLook();

/* ── what this device keeps: unsaved checks, and saves that wait for the internet ── */
const _rtdMem={};
function _rtdKept(k,none){
  const key='groovy-rtd-'+k+':'+_wrtU();if(_rtdMem[key])return _rtdMem[key];
  let v=null;try{v=JSON.parse(localStorage.getItem(key)||'null');}catch(e){}
  return v&&typeof v==='object'&&Array.isArray(v)===Array.isArray(none)?v:none;
}
function _rtdKeep(k,v){   // false: this device keeps nothing over a reload. The work goes on in memory
  const key='groovy-rtd-'+k+':'+_wrtU();
  try{localStorage.setItem(key,JSON.stringify(v));delete _rtdMem[key];return true;}catch(e){_rtdMem[key]=v;return false;}
}
const _rtdDraft=cn=>_rtdKept('draft',{})[cn]||null;
function _rtdPut(cn,d){
  const all=Object.assign({},_rtdKept('draft',{})),old=Date.now()-60*86400000;
  if(d)all[cn]=Object.assign({},d,{at:Date.now()});else delete all[cn];
  Object.keys(all).forEach(k=>{if(all[k].at<old)delete all[k];});
  if(!_rtdKeep('draft',all))_rtdSay('warn','This device cannot keep the check. Do not close or reload before you save.');
}
const _rtdStarted=d=>!!d&&(d.lines||[]).some(l=>l.good+l.bad+l.miss>0);
const rtdWaiting=()=>_rtdKept('wait',[]);
const _rtdDrop=sid=>_rtdKeep('wait',rtdWaiting().filter(x=>x.e.sid!==sid));
const _rtdWaits=cn=>rtdWaiting().find(x=>x.cn===cn)||null;
const _rtdId=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,8).padEnd(6,'0');

/* ── reading. A part that fails says so; it is never shown as an empty list ── */
const _rtdErr=e=>/permission/i.test(String(e&&(e.code||'')+e))?'The database does not allow this list yet (return_checks). Tell Afnan.':_wrtOffline()||/offline|unavailable|timeout/i.test(String(e&&(e.code||'')+e))?'No internet. The list could not be read.':'The list could not be read.';
async function _rtdGet(q){const s=await _wrtRace(getDocs(q),WRT_READ_MS);if(s.metadata&&s.metadata.fromCache)throw Object.assign(new Error('no answer from the server'),{code:'unavailable'});const l=[];s.forEach(d=>l.push({id:d.id,x:d.data()}));return l;}
const _rtdMine=(cn,c)=>{_rtd.mine[cn]=Date.now();_rtd.ck.set(cn,c);};                 // saved here. A list that was asked for before this moment does not know it yet
const _rtdNewer=(cn,t0)=>_rtd.mine[cn]>=t0;
const _rtdHold=l=>{l.forEach(r=>{const c=_rtd.ck.get(r.id);if(!(c&&c.rev>r.x.rev))_rtd.ck.set(r.id,r.x);});return l.length;};   // an answer that was on its way while he saved does not undo his save
function _rtdPart(k,fn,force){   // one part, once at a time
  if(_rtd.busy[k])return _rtd.busy[k];
  if(!force&&_rtd.loaded[k]&&Date.now()-_rtd.at[k]<_RTD_OLD_MS)return Promise.resolve();
  const R=_rtd;
  R.busy[k]=(async()=>{try{await fn();R.loaded[k]=true;R.at[k]=Date.now();R.err[k]='';}catch(e){console.warn('[returns] '+k+':',e&&e.message||e);R.err[k]=_rtdErr(e);}})().then(()=>{delete R.busy[k];_rtdPaint();});
  _rtdPaint();return R.busy[k];
}
async function _rtdChecksOf(receipts){   // the checks of these boxes; what has none is known to have none
  const t0=Date.now(),cns=receipts.filter(r=>r.status==='received'&&String(r.receivedDay||'')>=RTD_FROM).map(r=>r.trackingNumber);
  for(const ch of _wrtChunk(cns,30)){const l=await _rtdGet(query(collection(db,_RTD_COL),where('cn','in',ch)));const got=new Set(l.map(r=>r.id));_rtdHold(l);ch.forEach(c=>{if(!got.has(c)&&!_rtdNewer(c,t0))_rtd.ck.set(c,null);});}
}
async function _rtdDueRead(k,flag){
  const t0=Date.now(),l=await _rtdGet(query(collection(db,_RTD_COL),where(flag,'==',true),limit(_RTD_LIST)));
  _rtd.ck.forEach((c,cn)=>{if(c&&!_rtdNewer(cn,t0))c[flag]=false;});_rtd.full[k]=_rtdHold(l)>=_RTD_LIST;      // what is not in the answer is not due any more
}
const _RTD_READ={
  todo:async()=>{
    const t0=Date.now();await wrtLoadReceived();if(_wrt.rl.state!=='ok')throw new Error(_wrt.rl.err||'receipts');
    const has=new Set(_wrt.rl.rows.map(r=>r.trackingNumber));_wrt.rl.rows=Object.values(_wrt.cMap).filter(r=>r.status==='received'&&r.receivedAt>=t0&&!has.has(r.trackingNumber)).concat(_wrt.rl.rows);   // a box scanned while the list was read
    _rtd.older=[];_rtd.olderEnd=!_wrt.rl.limited||_wrt.rl.rows.some(r=>String(r.receivedDay)<RTD_FROM);await _rtdChecksOf(_wrt.rl.rows);},
  tu:()=>_rtdDueRead('tu','tuDue'),
  bad:()=>_rtdDueRead('bad','qcDue'),
  tuPast:async()=>{_rtdHold(await _rtdGet(query(collection(db,_RTD_COL),where('tuAt','>=',Date.now()-2*86400000),limit(_RTD_LIST))));},
  qcPast:async()=>{_rtdHold(await _rtdGet(query(collection(db,_RTD_COL),where('qcAt','>=',Date.now()-7*86400000),limit(_RTD_LIST))));},
  past:async()=>{const s=_rtdSpan();_rtd.full.past=_rtdHold(await _rtdGet(query(collection(db,_RTD_COL),where('checkedDay','>=',s[0]),where('checkedDay','<=',s[1]),limit(_RTD_BACK))))>=_RTD_BACK;},
  back:_rtdReadBack
};
const _rtdLoad=(k,force)=>_rtdPart(k,_RTD_READ[k],force);
/* On the way back: PostEx parcels that are returned (today's index) and Bridge parcels that Bridge says are returned, less every box with a receipt. */
async function _rtdReadBack(){
  const px=await _rtdGet(query(collection(db,'postex_orders'),where('statusCategory','==','returned'),where('transactionDate','>=',RTD_BACK_FROM),orderBy('transactionDate','desc'),limit(_RTD_BACK)));
  let br=[],bad='';try{br=await _rtdGet(query(collection(db,'bridge_parcels'),where('stage','==','returned'),limit(_RTD_LIST)));}catch(e){bad='The Bridge boxes could not be read.';}
  const rows=px.map(r=>{const cn=wrtCnNorm(r.x.trackingNumber||r.id);return Object.assign({cn:cn,courier:'PostEx',order:String(r.x.orderRefNumber||''),says:String(r.x.status||'')},rtdSince(r.x));}).concat(br.map(r=>rtdBridgeRow(r.id,r.x)).filter(r=>r&&r.day>=RTD_BACK_FROM));
  await _wrtLoadReceiptsFor(rows.map(r=>r.cn));if(_wrt.rcState==='error')throw new Error(_wrt.rcErr);
  _rtd.full.back=px.length>=_RTD_BACK||br.length>=_RTD_LIST;_rtd.back={rows:rows,bad:bad};
}
async function _rtdOlder(){   // 200 receipts more, for boxes that wait longer than the newest 200
  await _rtdPart('older',async()=>{
    const all=_wrt.rl.rows.concat(_rtd.older),last=all.reduce((m,r)=>Math.min(m,r.receivedAt),Infinity),l=(await _rtdGet(query(collection(db,WRT_COLLECTION),where('receivedAt','<',last),orderBy('receivedAt','desc'),limit(WRT_RECV_LIMIT)))).map(r=>r.x);
    _rtd.olderEnd=l.length<WRT_RECV_LIMIT||l.some(r=>String(r.receivedDay)<RTD_FROM);_rtd.older=_rtd.older.concat(l);await _rtdChecksOf(l);
  },true);
}
/* Refresh reads only the tab that is open. */
function rtdRefresh(){
  _rtd.msg=null;
  if(_rtd.box)return rtdOpen(_rtd.box.cn);
  const t=_rtd.tab;return Promise.all((t==='scan'?['todo','tu','bad']:t==='tu'?['tu','tuPast']:t==='bad'?['bad','qcPast']:[t]).map(k=>_rtdLoad(k,true)));
}
function _rtdBars(){   // names, sizes, barcodes and pictures: the Product Library's own copy on this device. Read at the first need, not when the page opens
  if(typeof plibBars!=='function'||_rtd.barsP)return _rtd.barsP||Promise.resolve();
  _rtd.M=plibBars();
  return _rtd.barsP=plibBarsLoad().catch(()=>console.warn('[returns] the product names could not be read')).then(()=>{_rtd.M=plibBars()||_rtd.M;if(!_rtd.M)_rtd.barsP=null;_rtdPaint();});   // not read: the next piece asks again
}

/* ── saves. They never throw: {ok, docs} | {ok, kept} | {ok:false, code, error} ── */
/* One transaction over the boxes in `cns`. fn(the check as the server has it, cn) -> what js/rtd-core.js answers. One refusal: nothing is written. */
async function _rtdTx(cns,fn,here){   // here: the box must still be received
  if(_wrtOffline())return{ok:false,code:'offline',error:'No internet. Nothing was saved.'};
  let out=[];
  try{
    await _wrtRace(runTransaction(db,async tx=>{
      const snaps=await Promise.all(cns.map(c=>tx.get(doc(db,_RTD_COL,c))));
      if(here){const r=await Promise.all([WRT_COLLECTION,'project_denim_returns'].map(c=>tx.get(doc(db,c,cns[0]))));if(!r.some(s=>s.exists()&&s.data().status==='received'))throw Object.assign(new Error('Somebody removed this box from Returns. Scan it again, then check it.'),{rtd:'refused'});}
      out=snaps.map((s,i)=>{const cur=s.exists()?s.data():null,r=fn(cur,cns[i]);if(r.error)throw Object.assign(new Error(r.error),{rtd:r.code,cur:cur,cn:cns[i]});return r;});
      out.forEach((r,i)=>{if(!r.same)tx.set(doc(db,_RTD_COL,cns[i]),r.doc);});
    }),WRT_READ_MS);
    out.forEach((r,i)=>_rtdMine(cns[i],r.doc));return{ok:true,docs:out.map(r=>r.doc),same:out.every(r=>r.same)};
  }catch(e){
    if(e.rtd){if(e.cur)_rtdMine(e.cn,e.cur);return{ok:false,code:e.rtd,error:e.message};}
    const t=String((e.code||'')+' '+(e.message||e));console.warn('[returns] save:',t);
    if(_wrtOffline()||/offline|unavailable|timeout/i.test(t))return{ok:false,code:'offline',error:'No internet. Nothing was saved.'};
    return{ok:false,code:'failed',error:/permission/i.test(t)?'The database does not allow this yet (return_checks). Tell Afnan.':'It did not work. Try again.'};
  }
}
const _rtdLog=(what,text)=>{try{if(typeof logActivity==='function')logActivity(what,text);}catch(e){}};
async function _rtdSend(x){   // a check, now or later. The time is when he pressed
  const now=Date.now(),r=await _rtdTx([x.cn],cur=>rtdSave(cur,x.e,_rtdMe(),now-x.t>40*3600000?now:x.t),true);
  if(r.ok&&!r.same)_rtdLog('Return checked',x.cn);return r;
}
let _rtdSending=null,_rtdTimer=0;
function rtdSendWaiting(){
  if(_rtdSending)return _rtdSending;
  _rtdSending=(async()=>{
    const u=_wrtU();let n=0;
    for(const x of rtdWaiting().filter(x=>!x.bad)){
      const r=await _rtdSend(x);if(_wrtU()!==u||r.code==='offline'||r.code==='failed')break;
      if(r.ok){n++;_rtdDrop(x.e.sid);}else _rtdKeep('wait',rtdWaiting().map(y=>y.e.sid===x.e.sid?Object.assign({},y,{bad:r.error}):y));
    }
    return n;
  })().catch(e=>{console.warn('[returns] sending failed:',e);return 0;}).then(n=>{_rtdSending=null;_rtdLater();if(n)_rtdSay('ok',n===1?'The check that waited is saved.':n+' checks that waited are saved.');_rtdPaint();return n;});
  return _rtdSending;
}
function _rtdLater(){clearTimeout(_rtdTimer);if(rtdWaiting().some(x=>!x.bad))_rtdTimer=setTimeout(rtdSendWaiting,60000);}   // the browser does not always say that the internet is back

/* ── what the page says ── */
const _rtdSay=(kind,text)=>{_rtd.msg=text?{kind:kind,text:text}:null;};
function _rtdTone(bad){
  try{const C=window.AudioContext||window.webkitAudioContext,c=_rtd.audio=_rtd.audio||new C();(bad?[0,.22]:[0]).forEach(t=>{const o=c.createOscillator(),g=c.createGain();o.type=bad?'square':'sine';o.frequency.value=bad?220:1100;g.gain.value=bad?.3:.12;o.connect(g);g.connect(c.destination);o.start(c.currentTime+t);o.stop(c.currentTime+t+(bad?.15:.08));});}catch(e){}
  if(bad)try{navigator.vibrate([200,80,200]);}catch(e){}
}
const _rtdLoud=text=>{_rtdSay('bad',text);_rtdTone(true);};   // he looks at the clothes, not at the screen

/* ── scanning ── */
/* A code from the box or from the scanner. One after the other: a fast scanner never overtakes a read. */
function rtdTake(raw,at){
  const code=scbNormalise(raw);if(!code||!rtdCanSee())return _rtd.line;
  if(code===_rtd.last&&Math.abs(at-_rtd.lastAt)<_RTD_TWICE_MS)return _rtd.line;
  _rtd.last=code;_rtd.lastAt=at;
  _rtd.line=_rtd.line.then(()=>_rtdCode(code)).catch(e=>{console.warn('[returns] scan failed:',e);_rtdLoud('That did not work. Scan it again.');}).then(_rtdPaint);
  return _rtd.line;
}
const _rtdHits=code=>{const B=_rtd.M&&_rtd.M.bars,k=rtdKey(code),seen={};return(B&&Object.prototype.hasOwnProperty.call(B,k)?B[k]:[]).filter(h=>{const s=h.it.code+'|'+h.z;return h.it.code&&!seen[s]&&(seen[s]=true);}).map(h=>({sku:h.z==='One size'?h.it.code:rtdLabel(h.it.code+'-'+h.z),title:h.it.name,size:h.z}));};
async function _rtdCode(code){
  const b=_rtd.box,open=!!b&&b.state==='ok'&&!!b.d;
  if(rtdKind(code,open,_rtdHits(code).length>0)==='box')return _rtdBox(code);
  if(!b)return _rtdLoud(`${code} is a piece. First scan the box it came in.`);
  if(!open)return _rtdLoud(`${code} was not counted. ${b.state==='loading'?'The box is still being read.':'This box is checked already.'}`);
  if(!rtdCanSave())return _rtdSay('warn','This account can only look.');
  if(_rtd.saving||_rtdWaits(b.cn))return _rtdLoud(`${code} was not counted: the check is being saved.`);
  if(b.busy)return _rtdLoud(`${code} was not counted: the first order is still being read. Scan it again.`);
  if(!b.d.holds)return _rtdLoud('First say what is in the box, then scan the pieces.');
  const line=b.d.lines.find(l=>l.sku===rtdLabel(code)),p=rtdSku(code);if(!line)await _rtdBars();     // a label of this order says what it is; a barcode, or a piece of another order, needs the product list
  let l=_rtdHits(code);
  if(line)l=[{sku:line.sku,title:line.title,size:line.size}];
  else if(p){const it=_rtd.M&&_rtd.M.byCode.get(p.art);l=[{sku:rtdLabel(code),title:it?it.name:p.art,size:p.size}];}
  const mine=l.filter(h=>b.d.lines.some(x=>x.sku===h.sku));if(mine.length===1)l=mine;          // a barcode on two sizes: the one that is in this order
  if(!l.length)return _rtdLoud(`${code} is not known. It was not counted. Type its label, for example GH043-M.`);
  if(l.length>1){_rtd.ask={cn:b.cn,code:code,l:l};_rtdSay('');return _rtdTone(true);}
  _rtdPieceIn(l[0]);
}
function _rtdPieceIn(p,more){
  const b=_rtd.box,r=rtdPiece(b.d,p,more);_rtd.ask=null;
  if(r.said==='full'){if(r.i<0)return _rtdLoud('This box has too many lines. Tell Afnan.');_rtd.ask={cn:b.cn,more:p};_rtdSay('');return _rtdTone(true);}
  _rtdSet(r.d);_rtd.fresh=p.sku;const l=r.d.lines[r.i];
  if(r.said==='extra'&&b.d.listed)_rtdLoud(`${p.sku} is NOT in this order. It is counted as ${more&&b.d.lines.some(x=>x.sku===p.sku&&!x.extra)?'one more than the order had':'extra'}. Mark it Good or Damaged.`);
  else{_rtdTone();_rtdSay('ok',`${l.sku}: Good${l.want>1?' '+l.good+' of '+l.want:''}`);}
}
const _rtdSet=d=>{_rtd.box.d=d;_rtdPut(_rtd.box.cn,Object.assign({seen:_rtd.box.seen},d));};
/* A box. Today's engine receives it; then its check opens. */
async function _rtdBox(code){
  const cn=rtdKey(code).replace(/^#/,''),have=_rtd.box&&_rtd.box.cn===cn;
  if(!rtdCanSave()){const k=_rtd.ck.get(cn)||_wrt.cMap[cn];return k?rtdOpen(cn):_rtdSay('warn','This account can only look.');}
  if(have&&_rtd.box.state==='ok')return _rtdSay('ok','This box is open already. Scan the pieces.');
  if(_wrtOffline()){if(_rtdReceipt(cn))return rtdOpen(cn);return _rtdLoud(`No internet. ${code} was NOT received. Keep the box and scan it again later.`);}
  _rtdSay('');_rtd.reading=code;_rtdPaint();
  let r;try{
    if(rtdCourier(cn)==='Bridge')r=await _rtdBridge(cn)||await wrtScan(code);
    else{r=await wrtScan(code);const rs=_wrt.rs;if(rs&&/^(notfound|invalid)$/.test(rs.kind)&&/^\d{1,10}$/.test(cn)){const b=await _rtdBridge('',cn);if(b)r=b;}}
  }finally{_rtd.reading='';}
  const old=_rtd.box&&_rtd.box.d&&_rtd.box.cn!==cn&&_rtdStarted(_rtd.box.d)?_rtd.box.cn:'';
  await _rtdAfter(r);if(old&&_rtd.msg&&_rtd.msg.kind==='ok')_rtd.msg={kind:'warn',text:_rtd.msg.text+` The check of ${old} is not saved yet.`};
}
/* A Bridge box: its number, or its order number, is in bridge_parcels. The engine gets the same few fields it reads of a PostEx parcel. null: Bridge does not know it. */
async function _rtdBridge(cn,order){
  let x=null,id='';
  if(cn){const l=await _rtdGet(query(collection(db,'bridge_parcels'),where('trackingNumber','==',cn),limit(1)));if(l.length){x=l[0].x;id=l[0].id;}}
  else{const s=await _wrtRace(getDoc(doc(db,'bridge_parcels',order)),WRT_READ_MS);if(s.exists()){x=s.data();id=order;}}
  const no=x&&wrtCnNorm(x.trackingNumber);if(!no||!wrtCnValid(no)||x.mode==='test')return null;
  if(!cn&&_wrt.rs&&/^(notfound|invalid)$/.test(_wrt.rs.kind))wrtClear();
  const px={trackingNumber:no,orderRefNumber:'#'+(x.orderNumber||id),cityName:String(x.cityName||''),status:x.stage==='returned'?'Returned':String(x.rawStatus||x.stage||''),orderDetail:''},rs={kind:'loading',input:no,cn:no};
  if(_wrt.inflight[no])return{ok:false,code:'inflight'};
  _wrt.inflight[no]=rs;if(!_wrtSticky(_wrt.rs))_wrt.rs=rs;
  try{return await _wrtPrepare(rs,px,no,'scan',null);}finally{delete _wrt.inflight[no];}
}
/* What the engine did. Received, or received before: the check opens. Anything else is a card that asks. */
async function _rtdAfter(r){
  const rs=_wrt.rs;let cn='',before=null;
  if(r&&r.ok&&r.doc){cn=r.doc.trackingNumber;_rtdTone();}
  else if(rs&&rs.kind==='already'){cn=rs.cn;before=rs.receipt;}
  else if(r&&r.code==='already'&&_wrt.log[0])cn=_wrt.log[0].cn;
  if(rs&&/^(already|saved)$/.test(rs.kind))wrtClear();
  const wait=_wrtSticky(_wrt.rs);
  if(cn){
    await rtdOpen(cn);const b=_rtd.box,d=b&&b.doc;
    if(d&&d.status==='checked')_rtdSay('warn',`${cn} is checked already, by ${d.checkedByName||d.checkedBy}.`);
    else _rtdSay('ok',before?`${cn} was received ${_rtdWhen(before.receivedAt)} by ${before.receivedByName||before.receivedBy}. Check it now.`:`${cn} is received. Check the pieces, or scan the next box.`);
    return;
  }
  if(wait){_rtd.box=null;_rtd.tab='scan';return _rtdTone(true);}
  if(rs&&/^(invalid|badcn)$/.test(rs.kind)){wrtClear();return _rtdLoud(`${rs.input||rs.cn} is not a box number or an order number that is known.`);}
  if(rs&&rs.kind==='error'){wrtClear();return _rtdLoud('NOT received. '+rs.err);}
  if(r&&r.code==='inflight')return _rtdSay('warn','This box is being read already.');
  if(_wrt.msg){const m=_wrt.msg;_wrt.msg=null;return m.kind==='err'?_rtdLoud('NOT received. '+m.text):_rtdSay('warn',m.text);}
}
async function _rtdCard(fn){   // a button of the card. Two presses are one
  if(_rtd.card)return;_rtd.card=1;_rtdPaint();
  try{const r=await fn();_rtd.card=0;await _rtdAfter(r);}catch(e){_rtdLoud('That did not work. Try again.');}
  _rtd.card=0;_rtdPaint();
}

/* ── one box ── */
const _rtdReceipt=cn=>{const c=_wrt.cMap[cn],d=_wrt.dMap[cn];return c&&c.status==='received'?c:d&&d.status==='received'?d:null;};
async function rtdOpen(cn,keepMsg){
  const was=_rtd.box;if(!was){_rtd.top=_rtdScroller().scrollTop||0;if(!(history.state&&history.state.rtd))history.pushState({rtd:1},'');}   // the browser's Back comes back to the lists
  const b=_rtd.box={cn:cn,state:'loading',rc:_rtdReceipt(cn),doc:_rtd.ck.get(cn)||null,d:null,seen:0,ex:null,err:''};
  Object.assign(_rtd,{ask:null,act:'',why:'',fresh:''});if(!keepMsg)_rtdSay('');_rtdPaint();if(!was)_rtdScroller().scrollTop=0;
  _rtdBars();
  try{
    const kept=_rtdDraft(cn);
    if(!_wrtOffline()){
      const s=await _wrtRace(getDoc(doc(db,_RTD_COL,cn)),WRT_READ_MS);if(!(s.metadata&&s.metadata.fromCache)){b.doc=s.exists()?s.data():null;_rtd.ck.set(cn,b.doc);}
      if(!b.rc){await _wrtReceiptsNow(cn);b.rc=_rtdReceipt(cn);}
    }
    b.seen=b.doc?b.doc.rev:0;
    if(b.doc&&b.doc.status==='checked'){b.state='ok';if(kept&&!_rtdWaits(cn))_rtdPut(cn,null);return _rtdDone(b);}
    if(!b.rc)throw Object.assign(new Error('no receipt'),{say:'This box is not received yet. Scan it.'});
    await _rtdPieces(b);
    if(kept&&kept.seen===b.seen&&_rtdStarted(kept))b.d=kept;                                  // he goes on where he stopped
    b.state='ok';
  }catch(e){b.state='bad';b.err=e.say||(_wrtOffline()?'No internet. The pieces of this box could not be read.':'The pieces of this box could not be read.');if(!e.say)console.warn('[returns] box:',e);}
  _rtdDone(b);
}
function _rtdDone(b){if(_rtd.box===b){_rtdPaint();_rtdFocus();}}
/* What should be in the box. b.d becomes an empty check: nothing is marked good before somebody looked. */
async function _rtdPieces(b){
  const rc=b.rc,ref=String(rc.orderRef||''),no=rtdOrderNo(ref),denimLines=new Set();let d=_wrt.dMap[b.cn],px={orderRefNumber:ref,orderDetail:''};
  if(rtdCourier(b.cn)==='PostEx'){const row=(_wrt.aw.rows||[]).find(r=>r.cn===b.cn);if(row)px=row.px;else{const s=await _wrtRace(getDoc(doc(db,'postex_orders',b.cn)),WRT_READ_MS);if(s.exists())px=s.data();}}
  const ol=no?await wrtOrderLines({orderRefNumber:'#'+no}):{ok:true,order:null,lines:[]};if(!ol.ok)throw ol.e;
  if(rc.denim||_wrt.dMap[b.cn]){if(!d){await _wrtReceiptsNow(b.cn);d=_wrt.dMap[b.cn];}b.denimLines=d&&d.status==='received'?(d.lines||[]):[];b.denimLines.forEach(l=>denimLines.add(rtdLabel(l.sku)));}
  const ctx=_wrt.den.ctx,skip=s=>denimLines.has(s)||!!b.denimLines&&_wrtSkuIsDenim(s,ctx),said=wrtItemsFromDetail(px.orderDetail),it=ol.order&&ol.lines.length?wrtItemsOf(ol.lines,px):{items:said,note:''};   // the order is here before its lines now and then: then the courier's text
  const o=ol.order&&typeof olkOrderModel==='function'?olkOrderModel(ol.order.id,ol.order.data):null,isEx=!!(o&&o.isEx)||/^EX/i.test(ref);
  b.order=o&&o.hasName?o.name:ref||'No order';b.note=it.note;b.ex=isEx?{of:o&&o.exchangeOf||''}:null;b.own=rtdInBox(rtdLines(it.items,skip),said);
  if(d&&d.status==='void')b.note='The count of the Babar pieces of this box was taken back on the Project Denim page. Count them there again.';
  b.d={holds:isEx?'':'parcel',listed:b.own.length>0,only:!!b.denimLines&&!b.own.length&&it.items.length>0,lines:isEx?[]:b.own,note:''};
}
async function _rtdHolds(h){   // an exchange: what is in the box?
  const b=_rtd.box;if(!b||!b.d)return;
  if(h==='parcel')_rtdSet(Object.assign({},b.d,{holds:h,listed:b.own.length>0,lines:b.own}));
  else{
    const no=rtdOrderNo(b.ex.of);b.busy=true;_rtdPaint();const ol=no?await wrtOrderLines({orderRefNumber:'#'+no}):{ok:true,order:null,lines:[]};b.busy=false;
    if(_rtd.box!==b)return;
    if(!ol.ok){_rtdSay('bad','The first order could not be read. Try again.');return _rtdPaint();}
    const l=ol.order?rtdLines(wrtItemsOf(ol.lines,{}).items):[];
    _rtdSet(Object.assign({},b.d,{holds:h,listed:l.length>0,only:false,lines:l}));
  }
  _rtdSay('');_rtdPaint();_rtdFocus();
}
function _rtdLists(back){
  Object.assign(_rtd,{box:null,ask:null,act:'',why:''});_rtdPaint();_rtdScroller().scrollTop=_rtd.top||0;_rtdFocus();
  if(!back&&history.state&&history.state.rtd){_rtd.skip=1;history.back();}
}
async function _rtdSave(){
  await _rtd.line;                                                                     // pieces scanned before he pressed are counted first
  const b=_rtd.box;if(!b||!b.d||b.busy||_rtd.saving||_rtdWaits(b.cn)||!rtdCanSave())return;
  const todo=_rtd.ask?'First answer the question about the last piece.':rtdTodo(b.d);if(todo){_rtdSay('warn',todo);_rtdPaint();return _rtdSeeOpen();}
  _rtd.saving=true;_rtdPaint();
  const d=b.d,x={cn:b.cn,t:Date.now(),e:{sid:b.sid=b.sid||_rtdId('C'),seen:b.seen,cn:b.cn,courier:rtdCourier(b.cn),order:b.order,exchangeOf:b.ex&&b.ex.of||'',holds:d.holds,listed:d.listed,denim:!!b.denimLines,only:!!d.only,note:d.note||'',lines:d.lines}};
  const r=await _rtdSend(x);_rtd.saving=false;
  const n=k=>d.lines.reduce((a,l)=>a+l[k],0),said=`${b.cn}: ${[[n('good'),'good'],[n('bad'),'damaged'],[d.holds==='old'?0:n('miss'),'missing']].filter(y=>y[0]).map(y=>y[0]+' '+y[1]).join(', ')||'no piece to check'}.`;
  if(r.ok){_rtdPut(b.cn,null);if(_rtd.box===b)_rtdLists();_rtdSay('ok',`Saved. ${said}${n('good')?' The good pieces are on the list For TU.':''}${n('bad')?' The damaged go to QC.':''}`);}
  else if(r.code==='offline'){
    if(_rtdKeep('wait',rtdWaiting().filter(y=>y.cn!==b.cn).concat(x))){_rtdPut(b.cn,null);if(_rtd.box===b)_rtdLists();_rtdLater();_rtdSay('warn',`NOT saved yet. ${said} No internet: it is kept on this device and goes by itself when the internet is back.`);_rtd.msg.kept=true;}
    else{_rtdDrop(x.e.sid);_rtdSay('bad','Not saved. No internet, and this device cannot keep it. Leave this page open and press Save again when the internet is back.');}
  }else{_rtdSay('bad','Not saved. '+r.error);if(r.code==='stale'&&_rtd.box===b){const c=_rtd.ck.get(b.cn);if(c&&c.status==='checked'){b.doc=c;b.d=null;_rtdPut(b.cn,null);}else if(c){b.doc=c;b.seen=c.rev;b.sid='';_rtdSet(d);}}}
  _rtdPaint();
}
function _rtdSeeOpen(){const n=document.querySelector&&document.querySelector('.rtd-piece.open');if(n&&n.scrollIntoView)n.scrollIntoView({block:'center'});}
/* A save that is one press: TU, QC, taking back, removing a receipt. */
async function _rtdDo(cns,fn,said,log){
  if(_rtd.saving)return;_rtd.saving=true;_rtdPaint();
  const r=await _rtdTx(cns,fn);_rtd.saving=false;
  if(r.ok){Object.assign(_rtd,{act:'',why:''});_rtdSay('ok',said);if(log)_rtdLog(log[0],log[1]);}
  else{_rtdSay('bad','Not saved. '+r.error);if(r.code==='stale'){if(_rtd.tab==='tu')_rtdLoad('tu',true);if(_rtd.tab==='bad'||!_rtdHere())_rtdLoad('bad',true);}}
  if(_rtd.box&&_rtd.ck.get(_rtd.box.cn)){const b=_rtd.box;b.doc=_rtd.ck.get(b.cn);if(b.doc.status!=='checked'&&r.ok&&!b.d){await rtdOpen(b.cn,true);}}
  _rtdPaint();return r;
}
const _rtdTuSave=rows=>{   // the rows he sees, box by box, in one go
  const by=new Map(),id=_rtdId('T');rows.forEach(r=>r.boxes.forEach(x=>{const m=by.get(x.cn)||{};m[r.sku]=x.n;by.set(x.cn,m);}));
  const n=rows.reduce((a,r)=>a+Math.abs(r.n),0);
  return _rtdDo([...by.keys()],(cur,cn)=>rtdTu(cur,{id:id,m:by.get(cn)},_rtdMe(),Date.now()),`Marked as done in TU: ${rtdPcs(n)}.`,['Returns done in TU',rtdPcs(n)]);
};
async function _rtdRemove(cn){   // the receipt was wrong. Not while a check stands
  if(_rtd.saving)return;const why=_rtd.why.trim();if(why.length<3){_rtdSay('warn','Write why it is removed.');return _rtdPaint();}
  _rtd.saving=true;_rtdPaint();
  try{
    const s=await _wrtRace(getDoc(doc(db,_RTD_COL,cn)),WRT_READ_MS);
    if(s.metadata&&s.metadata.fromCache)_rtdSay('bad','No internet. Nothing was changed.');
    else if(s.exists()&&s.data().status==='checked'){_rtd.ck.set(cn,s.data());_rtdSay('bad','This box has a check. Take the check back first, then remove the box.');}
    else{const r=await wrtVoid(cn,why);_wrt.msg=null;if(r.ok){_rtdPut(cn,null);_rtd.saving=false;_rtdLists();_rtdSay('ok',`${cn} is removed from Returns. It counts as not received.`);}else _rtdSay('bad',r.code==='offline'?'No internet. Nothing was changed.':'Not removed. Try again.');}
  }catch(e){_rtdSay('bad','Not removed. '+_rtdErr(e));}
  _rtd.saving=false;_rtdPaint();
}

/* ── drawing. Stored text goes in as text, never as HTML ── */
const _rtdEl=(tag,cls,kids,at)=>{const n=document.createElement(tag);if(cls)n.className=cls;(Array.isArray(kids)?kids:[kids]).forEach(k=>{if(k===undefined||k===null||k===''||k===false)return;if(typeof k==='object')n.appendChild(k);else if(Array.isArray(kids)){const s=document.createElement('span');s.textContent=String(k);n.appendChild(s);}else n.textContent=String(k);});
  Object.keys(at||{}).forEach(k=>{if(at[k]!==undefined&&at[k]!==false)n.setAttribute(k,at[k]===true?'':at[k]);});return n;};
function _rtdBtn(cls,text,fn,at){const b=_rtdEl('button','rtd-btn '+cls,text,Object.assign({type:'button'},at));if(at&&at.disabled)b.disabled=true;b.addEventListener('click',fn);return b;}
const _rtdTag=(kind,text)=>_rtdEl('span','rtd-tag '+kind,text);
const _rtdNote=(kind,text,more)=>_rtdEl('div','rtd-note '+kind,more?[_rtdEl('span','',text)].concat(more):text);
const _rtdMute=t=>_rtdEl('span','rtd-mute',t);
const _rtdMonths=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const _rtdDate=day=>{const p=String(day).split('-');return p.length===3?Number(p[2])+' '+_rtdMonths[Number(p[1])-1]:'';};
const _rtdWhen=ms=>{const d=rtdDay(ms);if(!d)return'';const t=new Date(Number(ms)+5*3600000).toISOString().slice(11,16);return(d===rtdDay(Date.now())?'today':_rtdDate(d))+' '+t;};
const _rtdAgo=n=>n===null?'':n===0?'today':n===1?'1 day':n+' days';
function _rtdPic(sku){
  const p=_rtdEl('span','rtd-pic',[]),s=rtdSku(sku),it=s&&_rtd.M&&typeof _plibM!=='undefined'&&_plibM&&_plibM.items.find(i=>i.code===s.art),src=it&&_plibImg(it.img,200);
  if(src){const i=document.createElement('img');i.src=src;i.alt='';i.loading='lazy';p.appendChild(i);}return p;
}
const _rtdName=l=>_rtdEl('span','rtd-name',[_rtdEl('b','',l.title),_rtdEl('span','rtd-sku',[_rtdEl('b','rtd-size',l.size),_rtdMute(l.sku)])]);
const _rtdNo=(cn,text)=>{const b=_rtdEl('button','rtd-no',text||cn,{type:'button'});b.addEventListener('click',()=>rtdOpen(cn));return b;};
const _rtdId2=(cn,order)=>_rtdEl('span','rtd-id',[_rtdNo(cn),_rtdMute([order||'No order',rtdCourier(cn)].join(', '))]);
const _rtdEmpty=t=>_rtdEl('p','rtd-note',t);
const _rtdList=(title,rows)=>_rtdEl('section','rtd-group',[title?_rtdEl('h2','',title):'',_rtdEl('ul','',rows)]);
function _rtdState(k,what){   // not read yet, or it failed. null: go on and draw
  if(_rtd.err[k])return[_rtdNote('bad',_rtd.err[k],[_rtdBtn('quiet','Try again',()=>_rtdLoad(k,true))])];
  return _rtd.loaded[k]?null:[_rtdEl('p','rtd-mute','Reading '+what)];
}
function _rtdMore(k,l,draw){   // 50 rows, then 50 more
  const n=_rtd.shown[k]||_RTD_PAGE,out=l.slice(0,n).map(draw);
  return{rows:out,more:l.length>n?_rtdEl('div','rtd-bar',[_rtdMute(`${n} of ${l.length} shown.`),_rtdBtn('',`Show ${Math.min(_RTD_PAGE,l.length-n)} more`,()=>{_rtd.shown[k]=n+_RTD_PAGE;_rtdPaint();})]):''};
}
function _rtdSearch(k,hint){
  const i=_rtdEl('input','rtd-in',[],{id:'rtd-q-'+k,type:'search',autocomplete:'off',placeholder:hint,'aria-label':hint});i.value=_rtd.q[k]||'';i.oninput=()=>{_rtd.q[k]=i.value;_rtdPaint();};return i;
}
const _rtdFits=(k,...t)=>{const q=String(_rtd.q[k]||'').toLowerCase().split(/\s+/).filter(Boolean),s=t.join(' ').toLowerCase();return q.every(w=>s.includes(w));};
function _rtdAskWhy(id,label,hint,press,go){   // the reason, in the page itself
  if(_rtd.act!==id)return _rtdBtn('quiet start',label,()=>{_rtd.act=id;_rtd.why='';_rtdPaint();const i=document.getElementById('rtd-why');if(i)i.focus();});
  const i=_rtdEl('input','rtd-in',[],{id:'rtd-why',type:'text',maxlength:200,autocomplete:'off',placeholder:hint,'aria-label':hint});i.value=_rtd.why;i.oninput=()=>{_rtd.why=i.value;};i.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();go();}};
  return _rtdEl('div','rtd-bar rtd-ask',[i,_rtdBtn('bad',press,go,{disabled:_rtd.saving}),_rtdBtn('','No',()=>{_rtd.act='';_rtdPaint();})]);
}

/* ── Scan and check ── */
function _rtdScanView(){
  const out=[],c=_rtdCardNode(),W=rtdWaiting(),today=rtdDay(Date.now());
  if(_rtd.reading)out.push(_rtdNote('','Reading '+_rtd.reading));
  if(c)out.push(c);
  const open=Object.keys(_rtdKept('draft',{})).filter(cn=>_rtdStarted(_rtdDraft(cn))&&!W.some(x=>x.cn===cn));
  if(open.length)out.push(_rtdList('Started, not saved',open.map(cn=>_rtdEl('li','rtd-row slim',[_rtdId2(cn,(_rtdReceipt(cn)||{}).orderRef),_rtdTag('warn','Not saved'),_rtdBtn('key','Go on',()=>rtdOpen(cn))]))));
  const rows=_wrt.rl.state==='ok'?_wrt.rl.rows.filter(r=>r.status==='received'&&r.receivedDay===today):[],left=rows.filter(r=>!_rtdIsChecked(r.trackingNumber));
  if(rows.length){const m=_rtdMore('scan',rows,r=>_rtdEl('li','rtd-row slim'+(_rtd.fresh===r.trackingNumber?' new':''),[_rtdId2(r.trackingNumber,r.orderRef),_rtdMute(`${_rtdWhen(r.receivedAt).replace('today ','')}, ${r.receivedByName||r.receivedBy}`),_rtdIsChecked(r.trackingNumber)?_rtdTag('ok','Checked'):_rtdBtn('key','Check',()=>rtdOpen(r.trackingNumber))]));
    out.push(_rtdList(`Received today: ${rows.length}${left.length?', '+left.length+' not checked':', all checked'}`,m.rows),m.more);}
  else if(!c&&!_rtd.reading){const s=_rtdState('todo','the boxes of today');if(s)out.push(...s);else out.push(_rtdEl('div','rtd-hint',[_rtdEl('h2','','Scan the label of the box'),_rtdEl('p','','It is received at once. Then check the pieces, or scan the next box and check later.')]));}
  return out;
}
const _rtdIsChecked=cn=>((_rtd.ck.get(cn)||{}).status==='checked');
/* What the engine asks: several boxes with one order number, a box nobody knows, a parcel the courier does not show as returned, a box with Babar pieces. */
function _rtdCardNode(){
  const rs=_wrt.rs;if(!rs||!/^(choose|notfound|ready)$/.test(rs.kind))return null;
  const off=!!_rtd.card||!!rs.busy,no=()=>{wrtClear();_rtdPaint();_rtdFocus();},kids=[],w=_wrt.waiting.length,px=rs.px||{};
  const note=()=>{const i=_rtdEl('input','rtd-in',[],{id:'rtd-note',type:'text',maxlength:300,autocomplete:'off',placeholder:'What is on the box?','aria-label':'What is on the box'});i.value=rs.note||'';i.oninput=()=>wrtFormSet(0,'note',i.value);return i;};
  if(rs.kind==='choose'){
    kids.push(_rtdEl('h2','','Which box is it?'),_rtdEl('p','',`${rs.input} has ${rs.cands.length} boxes. Look at the number on the label.`),_rtdEl('ul','rtd-cands',rs.cands.map(c=>_rtdEl('li','',[_rtdEl('span','rtd-id',[_rtdEl('b','',c.cn),_rtdMute(c.items.length?wrtItemsSummary(c.items):c.status)]),_rtdBtn('key','This one',()=>_rtdCard(()=>_wrtPick(rs,c.cn)),{disabled:off})]))),_rtdBtn('','None of them',()=>{_wrtUnpick(rs);_rtdPaint();}));
  }else if(rs.kind==='notfound'){
    kids.push(_rtdEl('h2','',`${rs.cn} is not known`),_rtdEl('p','','PostEx and Bridge have no box with this number. If the box is really here, record it with a note.'),_rtdEl('div','rtd-bar',[_rtdBtn('key','Record it',()=>{wrtRecordUnmatched();_rtdPaint();const i=document.getElementById('rtd-note');if(i)i.focus();}),_rtdBtn('','Scan again',no)]));
  }else{
    kids.push(_rtdEl('h2','',rs.cn),_rtdMute([px.orderRefNumber,rtdCourier(rs.cn)].filter(Boolean).join(', ')));
    if(rs.unmatched)kids.push(note());
    if(rs.mmNeeded&&!rs.unmatched&&!rs.mmOk)kids.push(_rtdNote('warn',`The courier does not show this box as returned. It says "${px.status||'nothing'}".`),_rtdEl('div','rtd-bar',[_rtdBtn('key','The box is here',()=>{wrtConfirmMismatch();if(rs.denim)return _rtdPaint();_rtdCard(()=>wrtSave());}),_rtdBtn('','Cancel',no)]));
    else{
      if(rs.denim&&rs.parcel){
        kids.push(_rtdEl('p','','This box has Babar (denim) pieces. Count them here first. The other pieces come after.'));
        rs.parcel.items.forEach((it,i)=>{
          const l=rs.form.lines[i]||{},sel=(k,o,lab)=>{const s=_rtdEl('select','rtd-in',o.map(x=>{const e=_rtdEl('option','',x[1],{value:x[0]});return e;}),{id:'rtd-dn-'+k+i,'aria-label':lab+' '+it.title});s.value=String(k==='qty'?l.qtyBack:l.condition||'good');s.onchange=()=>{wrtFormSet(i,k,s.value);_rtdPaint();};return s;};
          kids.push(_rtdEl('div','rtd-dens',[_rtdPic(it.sku),_rtdName({title:it.title,size:it.size||'-',sku:it.sku||'No label'}),sel('qty',Array.from({length:it.qty+1},(x,n)=>[String(n),`${n} of ${it.qty} back`]),'Pieces back'),sel('lcond',[['good','Good'],['damaged','Damaged'],['missing','Missing']],'Condition')]));
        });
      }
      if(rs.priorC)kids.push(_rtdMute('This box was received before and then removed. The old record is kept.'));
      if(rs.msg)kids.push(_rtdNote('bad',rs.msg));
      kids.push(_rtdEl('div','rtd-bar',[_rtdBtn('key go',off?'Saving':'Receive this box',()=>_rtdCard(()=>wrtSave()),{disabled:off}),_rtdBtn('','Cancel',no,{disabled:off})]));
    }
  }
  if(w)kids.push(_rtdMute(`${w} more ${w===1?'box needs':'boxes need'} an answer after this.`));
  return _rtdEl('section','rtd-panel ask',kids);
}

/* ── one box ── */
const _RTD_MARKS=[['good','Good','ok'],['bad','Damaged','warn'],['miss','Missing','']];
function _rtdPieceRow(b,l,i){
  const d=b.d,off=_rtd.saving||b.busy||!rtdCanSave(),left=d.holds==='old'?0:rtdLeft(l),n=l.good+l.bad+l.miss,press=fn=>()=>{_rtd.fresh='';_rtdSay('');_rtdSet(fn(b.d));_rtdPaint();};
  const old=d.holds==='old',want=l.extra?_rtdTag('bad',d.listed?'Not in this order':'Counted'):_rtdMute(l.want>1?`${l.want} in the order`:old?'In the first order':'1 in the order');
  const main=_rtdEl('div','rtd-marks',_RTD_MARKS.filter(m=>m[0]!=='miss'||!l.extra&&!old).map(m=>{const k=l[m[0]];return _rtdBtn('rtd-mark '+m[0]+(k?' on':''),[_rtdEl('span','',m[1]),l.want>1||l.extra&&n>1?_rtdEl('b','',String(k)):''],press(x=>rtdMark(x,i,m[0])),{'aria-pressed':String(k>0),'aria-label':`${m[1]}, ${l.sku}${k?', '+k:''}`,id:`rtd-m-${m[0]}-${i}`,disabled:off});}));
  const kids=[_rtdPic(l.sku),_rtdEl('div','rtd-what',[_rtdName(l),want]),main,_rtdEl('div','rtd-side',n?_rtdBtn('quiet',l.extra?'Remove':'Clear',press(x=>rtdClear(x,i)),{'aria-label':(l.extra?'Remove ':'Clear ')+l.sku,disabled:off}):_rtdMute(old?'':'Not marked'))];
  if(l.bad){
    const o=/^Other/.test(l.why),t=o?l.why.replace(/^Other:? ?/,''):'';
    kids.push(_rtdEl('div','rtd-whys',[_rtdEl('b','',l.bad>1?`What is wrong with the ${l.bad}?`:'What is wrong?')].concat(RTD_WHY.map(w=>_rtdBtn('rtd-tog',w,press(x=>rtdWhy(x,i,w)),{'aria-pressed':String(w==='Other'?o:l.why===w),disabled:off})),o?(()=>{const f=_rtdEl('input','rtd-in',[],{id:'rtd-o-'+i,type:'text',maxlength:80,autocomplete:'off',placeholder:'Write what is wrong','aria-label':'What is wrong with '+l.sku});f.value=t;f.oninput=()=>_rtdSet(rtdWhy(b.d,i,f.value.trim()?'Other: '+f.value.trim():'Other'));return f;})():'')));
  }
  return _rtdEl('li','rtd-piece'+(left?' open':' full')+(l.extra&&d.listed?' extra':'')+(_rtd.fresh===l.sku?' new':''),kids);
}
function _rtdBabar(b){
  if(!b.denimLines||!b.denimLines.length)return'';
  return _rtdEl('section','rtd-panel',[_rtdEl('h2','','Babar pieces, counted already'),_rtdEl('p','rtd-mute','They go to Babar, not into TU.')].concat(b.denimLines.map(l=>_rtdEl('div','rtd-line',[_rtdEl('b','',[l.title,l.size].filter(Boolean).join(', ')),_rtdMute(`${l.qtyBack} of ${l.qtySent}, ${l.condition}`)]))));
}
function _rtdBoxView(b){
  const c=b.doc&&b.doc.status==='checked'?b.doc:null,rc=b.rc,w=_rtdWaits(b.cn),out=[];
  out.push(_rtdEl('div','rtd-head',[_rtdEl('div','',[_rtdEl('h1','',c?c.order||'No order':b.order||rc&&rc.orderRef||b.cn),_rtdMute([b.cn,rtdCourier(b.cn),rc?'received '+_rtdWhen(rc.receivedAt)+' by '+(rc.receivedByName||rc.receivedBy):''].filter(Boolean).join(', ')),
    _rtdEl('span','rtd-tags',[b.ex||c&&c.exchangeOf?_rtdTag('warn',`Exchange${(c?c.exchangeOf:b.ex.of)?' of '+(c?c.exchangeOf:b.ex.of):''}`):'',rc&&rc.unmatched?_rtdTag('warn','Courier does not know it'):'',rc&&rc.statusMismatch?_rtdTag('warn','Courier did not show it as returned'):''])]),_rtdBtn('','Back to the list',()=>_rtdLists())]));
  if(b.state==='loading')return out.concat(_rtdEl('p','rtd-mute','Reading the pieces'));
  if(b.state==='bad')return out.concat(_rtdNote('bad',b.err,[_rtdBtn('quiet','Try again',()=>rtdOpen(b.cn))]));
  if(c)return out.concat(_rtdCheckedView(c),_rtdBabar(b));
  if(w)return out.concat(_rtdNote(w.bad?'bad':'warn',w.bad?'Not saved. '+w.bad:'Not saved yet. The check waits on this device for the internet.'));
  const d=b.d,done=rtdWaiting().length;
  if(!d.holds){
    out.push(_rtdEl('section','rtd-panel ask',[_rtdEl('h2','','This is an exchange. What is in the box?'),_rtdEl('div','rtd-two',[
      _rtdBtn('big',[_rtdEl('b','','The new pieces'),_rtdMute('The customer did not take the exchange.')],()=>_rtdHolds('parcel'),{disabled:b.busy||!rtdCanSave(),id:'rtd-h-new'}),
      _rtdBtn('big',[_rtdEl('b','','The old piece'),_rtdMute(`The customer sent back a piece of ${b.ex.of||'the first order'}.`)],()=>_rtdHolds('old'),{disabled:b.busy||!rtdCanSave(),id:'rtd-h-old'})])]));
    return out.concat(_rtdRemoveNode(b));
  }
  const A=_rtd.ask&&_rtd.ask.cn===b.cn?_rtd.ask:null,total=d.lines.reduce((a,l)=>a+l.want,0),left=d.lines.reduce((a,l)=>a+rtdLeft(l),0),more=d.lines.reduce((a,l)=>a+(l.extra?l.good+l.bad:0),0),cnt=d.lines.reduce((a,l)=>a+l.good+l.bad+l.miss,0)-(d.listed?more:0),off=_rtd.saving||b.busy||!rtdCanSave();
  if(b.note)out.push(_rtdNote('warn',b.note));
  if(!d.listed&&!d.only)out.push(_rtdNote('warn','The pieces of this order are not known here. Scan or type the label of each piece in the box.'));
  if(d.only)out.push(_rtdNote('ok','This box held only Babar pieces. Press Save when it is empty.'));
  if(A&&A.more)out.push(_rtdNote('bad',`${A.more.sku} is counted already. Is there really one more in the box?`,[_rtdBtn('key','Yes, one more',()=>{_rtdPieceIn(A.more,true);_rtdPaint();_rtdFocus();}),_rtdBtn('','No, the same piece',()=>{_rtd.ask=null;_rtdPaint();_rtdFocus();})]));
  if(A&&A.l)out.push(_rtdNote('bad',`The barcode ${A.code} is on ${A.l.length} labels. Which one is this piece?`,A.l.map(h=>_rtdBtn('key',h.sku,()=>{_rtdPieceIn(h);_rtdPaint();_rtdFocus();}))));
  out.push(_rtdEl('section','rtd-group',[_rtdEl('div','rtd-line wide',[_rtdEl('h2','',d.holds==='old'?'Which piece came back?':d.lines.length?`${cnt} of ${Math.max(total,cnt)} marked${d.listed&&more?', '+more+' not in the order':''}`:'Pieces'),d.holds==='parcel'&&total>1&&left?_rtdBtn('','All good',()=>{_rtdSay('');_rtdSet(rtdAllGood(b.d));_rtdPaint();},{id:'rtd-all',disabled:off}):'']),d.lines.length?_rtdEl('ul','rtd-pieces',d.lines.map((l,i)=>_rtdPieceRow(b,l,i))):'']));
  if(d.holds&&b.ex&&rtdCanSave())out.push(_rtdBtn('quiet start',d.holds==='old'?'It is not the old piece: show the new pieces':'It is not the new pieces: show the first order',()=>_rtdHolds(d.holds==='old'?'parcel':'old'),{disabled:off||b.busy}));
  out.push(_rtdBabar(b));
  if(rtdCanSave())out.push(_rtdEl('div','rtd-foot',[_rtdEl('span','rtd-mute',rtdTodo(d)||'Everything is marked.'),_rtdBtn('key go',_rtd.saving?'Saving':'Save the check',_rtdSave,{id:'rtd-save',disabled:off})]));
  return out.concat(_rtdRemoveNode(b));
}
const _rtdRemoveNode=b=>rtdCanSave()&&_wrt.cMap[b.cn]&&_wrt.cMap[b.cn].status==='received'?_rtdAskWhy('void','Wrong box? Remove it from Returns','Why is it removed?','Remove it',()=>_rtdRemove(b.cn)):'';
function _rtdCheckedView(c){
  const due=rtdDue(c),left=rtdQcLeft(c),live=rtdQcLive(c),rows=c.lines.map(l=>{
    const q=live.filter(e=>e.sku===l.sku),parts=[l.good?_rtdTag('ok',l.good+' good'):'',l.bad?_rtdTag('warn',`${l.bad} damaged: ${l.why}`):'',l.miss?_rtdTag('bad',l.miss+' missing'):'',l.extra&&c.listed?_rtdTag('bad','Not in this order'):'',q.length?_rtdTag('',`QC: ${q.map(e=>e.to==='b'?'B grade':'repaired').join(', ')}`):'',left[l.sku]&&l.bad?_rtdTag('','Waits for QC'):''];
    return _rtdEl('li','rtd-row pcs',[_rtdPic(l.sku),_rtdName(l),_rtdEl('span','rtd-tags',parts)]);});
  const dk=Object.keys(due),out=[_rtdNote('ok',`Checked ${_rtdWhen(c.checkedAt)} by ${c.checkedByName||c.checkedBy}${c.holds==='old'?'. It was the old piece of the exchange':''}.`)];
  if(rows.length)out.push(_rtdList('Pieces',rows));
  out.push(_rtdEl('p','rtd-mute',dk.length?`Still to do in TU: ${dk.map(k=>(due[k]>0?'add ':'take off ')+Math.abs(due[k])+' '+k).join(', ')}.`:c.lines.some(l=>l.good)?'The good pieces are done in TU.':'Nothing to add in TU.'));
  if(rtdCanSave())out.push(_rtdAskWhy('undo','Take this check back','Why is it taken back?','Take it back',()=>{if(_rtd.why.trim().length<3){_rtdSay('warn','Write why it is taken back.');return _rtdPaint();}const id=_rtdId('U');_rtdDo([c.cn],cur=>rtdUndo(cur,{id:id,sid:c.sid,why:_rtd.why},_rtdMe(),Date.now()),'The check is taken back. Check the box again.',['Return check taken back',c.cn]);}));
  return out;
}

/* ── To check ── */
const _rtdTodoRows=()=>rtdToCheck((_wrt.rl.rows||[]).concat(_rtd.older),_rtd.ck);
function _rtdTodoView(){
  const s=_rtdState('todo','the boxes');if(s)return s;
  const l=_rtdTodoRows(),now=Date.now(),W=rtdWaiting(),out=[];
  if(!l.length)out.push(_rtdEmpty('Every box is checked.'));
  else{const m=_rtdMore('todo',l,r=>{const n=rtdDays(r.receivedDay,now),cn=r.trackingNumber,st=_rtdStarted(_rtdDraft(cn)),wait=W.some(x=>x.cn===cn);return _rtdEl('li','rtd-row'+(n>=3?' late':''),[_rtdId2(cn,r.orderRef),_rtdMute(`Received ${_rtdWhen(r.receivedAt)}, ${r.receivedByName||r.receivedBy}`),_rtdEl('span','rtd-tags',[n>=3?_rtdTag('bad',n+' days not checked'):n?_rtdTag('warn',_rtdAgo(n)+' not checked'):_rtdTag('','Today'),r.denim?_rtdTag('','Babar pieces'):'',r.condition==='damaged'?_rtdTag('warn','Box damaged'):'',st?_rtdTag('warn','Started'):'',wait?_rtdTag('warn','Waits for the internet'):'']),_rtdBtn(wait?'':'key',wait||!rtdCanSave()?'Open':st?'Go on':'Check',()=>rtdOpen(cn))]);});
    out.push(_rtdList(`${l.length} ${l.length===1?'box':'boxes'} to check, the oldest first`,m.rows),m.more);}
  if(!_rtd.olderEnd)out.push(_rtdEl('div','rtd-note warn',[_rtdEl('span','',`Only the newest ${(_wrt.rl.rows||[]).length+_rtd.older.length} boxes are looked at.`),_rtdBtn('quiet',_rtd.busy.older?'Reading':'Look at older boxes',_rtdOlder,{disabled:!!_rtd.busy.older})]));
  return out;
}

/* ── On the way back ── */
const _rtdBackRows=()=>!_rtd.back?[]:_rtd.back.rows.filter(r=>!_rtdReceipt(r.cn)).map(r=>Object.assign({n:rtdDays(r.day,Date.now())},r)).sort((a,b)=>(b.n||0)-(a.n||0)||(a.cn<b.cn?-1:1));
function _rtdBackView(){
  const s=_rtdState('back','the parcels');if(s)return s;
  const all=_rtdBackRows(),l=all.filter(r=>_rtdFits('back',r.cn,r.order,r.courier,r.says)),late=l.filter(r=>r.n>=RTD_LATE),rest=l.filter(r=>!(r.n>=RTD_LATE)),out=[];
  const row=r=>_rtdEl('li','rtd-row'+(r.n>=RTD_LATE?' late':''),[_rtdEl('span','rtd-id',[_rtdEl('b','rtd-cn',r.cn),_rtdMute([r.order||'No order',r.courier].join(', '))]),_rtdMute(`${r.courier} says: ${r.says}`),_rtdEl('span','rtd-num',[_rtdEl('b','',r.n===null?'-':r.n),`${r.n===1?'day':'days'} since ${r.booked?'booked':'it turned back'}`]),r.n>=RTD_LATE?_rtdTag('bad','Ask the courier'):_rtdTag('','On the way')]);
  out.push(_rtdEl('p','rtd-mute',`The courier says these come back. They did not arrive here. Counted from parcels booked since ${_rtdDate(RTD_BACK_FROM)}.`));
  if(_rtd.back.bad)out.push(_rtdNote('bad',_rtd.back.bad,[_rtdBtn('quiet','Try again',()=>_rtdLoad('back',true))]));
  if(all.length>8)out.push(_rtdSearch('back','Find a number or an order'));
  if(!l.length)out.push(_rtdEmpty(all.length?'Nothing fits that.':'Nothing is on the way back.'));
  if(late.length){const m=_rtdMore('late',late,row);out.push(_rtdList(`Ask the courier: ${late.length}, ${RTD_LATE} days or more`,m.rows),m.more);}
  if(rest.length){const m=_rtdMore('back',rest,row);out.push(_rtdList(`On the way: ${rest.length}`,m.rows),m.more);}
  if(_rtd.full.back)out.push(_rtdNote('warn',`Only the newest ${_RTD_BACK} parcels of PostEx and ${_RTD_LIST} of Bridge are looked at. Others are not in this list.`));
  return out;
}

/* ── For TU ── */
const _rtdHeld=()=>[..._rtd.ck.values()].filter(Boolean);
const _rtdTuList=()=>rtdTuRows(_rtdHeld().filter(c=>c.tuDue));
function _rtdTuView(){
  const s=_rtdState('tu','the list');if(s)return s;
  const l=_rtdTuList(),may=rtdCanSave(),out=[_rtdEl('p','rtd-mute','TU writes the stock. Add these pieces there, then press Done in TU. This screen changes no stock.')];
  const row=r=>_rtdEl('li','rtd-row tu'+(r.n<0?' late':''),[_rtdPic(r.sku),_rtdName(r),_rtdEl('span','rtd-num',[_rtdEl('b','',(r.n>0?'+':'')+r.n),r.n>0?'to add':'to take off']),_rtdMute(r.boxes.length===1?r.boxes[0].cn:r.boxes.length+' boxes'),may?_rtdBtn('key','Done in TU',()=>_rtdTuSave([r]),{disabled:_rtd.saving,'aria-label':`Done in TU: ${r.sku}, ${r.n}`}):'']);
  const plus=l.filter(r=>r.n>0),minus=l.filter(r=>r.n<0),sum=a=>a.reduce((t,r)=>t+Math.abs(r.n),0);
  if(!l.length)out.push(_rtdEmpty('Nothing to add in TU.'));
  else out.push(_rtdEl('div','rtd-bar',[_rtdBtn('','Print the list',_rtdPrint,{id:'rtd-print'}),may?_rtd.act==='tuall'?_rtdEl('span','rtd-bar',[_rtdEl('b','',`All ${sum(l)} pieces are done in TU?`),_rtdBtn('key','Yes, all done',()=>_rtdTuSave(l),{disabled:_rtd.saving}),_rtdBtn('','No',()=>{_rtd.act='';_rtdPaint();})]):_rtdBtn('','All done in TU',()=>{_rtd.act='tuall';_rtdPaint();}):'']));
  if(minus.length)out.push(_rtdNote('warn','A check was taken back after TU was done. Take these pieces off in TU.'),_rtdList(`Take off: ${rtdPcs(sum(minus))}`,minus.map(row)));
  if(plus.length)out.push(_rtdList(`Add: ${rtdPcs(sum(plus))}`,plus.map(row)));
  if(_rtd.full.tu)out.push(_rtdNote('warn',`Only ${_RTD_LIST} boxes are counted in this list. Mark these, then press Refresh for the rest.`));
  const t=_rtdState('tuPast','what was done');if(t)return out.concat(t);
  const by=new Map();_rtdHeld().forEach(c=>{const log=c.tuLog||[];log.forEach(e=>{if(e.undo||e.at<Date.now()-2*86400000||log.some(x=>x.undo===e.id))return;const g=by.get(e.id)||{id:e.id,at:e.at,by:e.byName||e.by,cns:[],m:{}};g.cns.push(c.cn);Object.keys(e.m).forEach(k=>{g.m[k]=(g.m[k]||0)+e.m[k];});by.set(e.id,g);});});
  const done=[...by.values()].sort((a,b)=>b.at-a.at);
  if(done.length){const m=_rtdMore('tuPast',done,g=>_rtdEl('li','rtd-row slim',[_rtdEl('b','rtd-wrap',Object.keys(g.m).map(k=>`${k} ${g.m[k]>0?'+':''}${g.m[k]}`).join(', ')),_rtdMute(`${_rtdWhen(g.at)}, ${g.by}`),may?_rtdBtn('quiet','Take back',()=>{const id=_rtdId('B');_rtdDo(g.cns,cur=>rtdTuBack(cur,{id:id,undo:g.id},_rtdMe(),Date.now()),'Taken back. The pieces are on the list again.',['Returns TU mark taken back',Object.keys(g.m).join(', ')]);},{disabled:_rtd.saving}):'']));out.push(_rtdList('Done in TU, last two days',m.rows),m.more);}
  return out;
}
function _rtdPrint(){
  const l=_rtdTuList(),x=r=>({title:r.title,sku:r.sku,size:r.size,n:r.n,boxes:r.boxes.length}),day=rtdDay(Date.now());
  return window.printDocument({type:'returns-tu',filename:'returns-for-tu-'+day+'.pdf',data:{documentNumber:day,rows:l.filter(r=>r.n>0).map(x),minus:l.filter(r=>r.n<0).map(x),issuedBy:_rtdMe().name}});
}

/* ── Damaged: the same list on this page and in the QC department ── */
function _rtdBadRows(){
  const l=rtdQcRows(_rtdHeld().filter(c=>c.qcDue)),may=rtdCanQc(),now=Date.now();
  if(!l.length)return[_rtdEmpty('No damaged piece waits for QC.')];
  const go=(r,to)=>{const id=_rtdId('Q');_rtdDo([r.cn],cur=>rtdQc(cur,{id:id,sku:r.sku,to:to},_rtdMe(),Date.now()),to==='good'?`${r.sku}: good after repair. It is on the list For TU.`:`${r.sku}: B grade.`,['Damaged return: '+(to==='good'?'repaired':'B grade'),r.sku+' '+r.cn]);};
  const m=_rtdMore('bad',l,r=>_rtdEl('li','rtd-row bad',[_rtdPic(r.sku),_rtdName(r),_rtdEl('span','rtd-id',[_rtdTag('warn',r.why||'Damaged'),_rtdMute(`${r.cn}, ${_rtdAgo(rtdDays(rtdDay(r.at),now))==='today'?'today':_rtdAgo(rtdDays(rtdDay(r.at),now))+' ago'}, ${r.by}`)]),may?_rtdEl('span','rtd-acts',[_rtdBtn('key','Good after repair',()=>go(r,'good'),{disabled:_rtd.saving}),_rtdBtn('','B grade',()=>go(r,'b'),{disabled:_rtd.saving})]):_rtdTag('','Waits for QC')]));
  return[_rtdList(`${rtdPcs(l.length)} ${l.length===1?'waits':'wait'} for QC, the oldest first`,m.rows),m.more,_rtd.full.bad?_rtdNote('warn',`Only ${_RTD_LIST} boxes are in this list.`):''];
}
function _rtdQcPast(){
  const may=rtdCanQc(),l=_rtdHeld().flatMap(c=>rtdQcLive(c).filter(e=>e.at>=Date.now()-7*86400000).map(e=>({c:c,e:e}))).sort((a,b)=>b.e.at-a.e.at);if(!l.length)return[];
  const m=_rtdMore('qcPast',l,x=>{const p=rtdLineOf(x.c,x.e.sku);return _rtdEl('li','rtd-row slim',[_rtdEl('span','rtd-id',[_rtdEl('b','',`${p.title}, ${p.size}`),_rtdMute(`${x.e.sku}, ${x.c.cn}`)]),_rtdEl('span','rtd-tags',[_rtdTag(x.e.to==='good'?'ok':'',x.e.to==='good'?'Good after repair':'B grade'),_rtdMute(`${_rtdWhen(x.e.at)}, ${x.e.byName||x.e.by}`)]),may?_rtdBtn('quiet','Take back',()=>{const id=_rtdId('R');_rtdDo([x.c.cn],cur=>rtdQcBack(cur,{id:id,undo:x.e.id},_rtdMe(),Date.now()),`${x.e.sku} waits for QC again.`,['Damaged return taken back',x.e.sku+' '+x.c.cn]);},{disabled:_rtd.saving}):'']);});
  return[_rtdList('Decided by QC, last 7 days',m.rows),m.more];
}
function _rtdBadView(){
  const s=_rtdState('bad','the damaged pieces');if(s)return s;
  return[_rtdEl('p','rtd-mute','QC looks at every damaged piece: good after repair, or B grade.')].concat(_rtdBadRows(),_rtdState('qcPast','what QC decided')||_rtdQcPast());
}
/* The panel in the QC department, above its B-stock. Called by js/qc-dept.js each time it draws that tab. */
function rtdQcMount(host){
  if(!rtdOn()||!(rtdCanQc()||_rtdLook())||!host)return;_rtdPerson();
  _rtd.qcHost=_rtdEl('div','rtd rtd-qc grvy-studio',[]);host.insertBefore(_rtd.qcHost,host.firstChild);_rtdQcPaint();
  Promise.all([_rtdLoad('bad'),_rtdLoad('qcPast')]).then(()=>{if(_rtdHeld().some(c=>c.qcDue))_rtdBars();});   // the pictures
}
function _rtdQcPaint(){
  const h=_rtd.qcHost;if(!h||h.isConnected===false)return;while(h.firstChild)h.removeChild(h.firstChild);
  const s=_rtdState('bad','the damaged returns');
  [_rtdEl('div','rtd-line wide',[_rtdEl('h2','','Damaged returns'),_rtdBtn('',_rtd.busy.bad?'Reading':'Refresh',()=>{_rtdLoad('bad',true);_rtdLoad('qcPast',true);},{disabled:!!_rtd.busy.bad})]),_rtd.msg?_rtdNote(_rtd.msg.kind,_rtd.msg.text):''].concat(s||_rtdBadRows(),s?[]:_rtdQcPast()).forEach(n=>{if(n)h.appendChild(n);});
}

/* ── History ── */
function _rtdAgain(){const p=_rtd.busy.past,go=()=>{_rtd.loaded.past=false;return _rtdLoad('past',true);};return p?p.then(go):go();}   // other days, also while the last ones are read
function _rtdSpan(){
  const t=rtdDay(Date.now()),b=n=>rtdDay(Date.now()-n*86400000);
  return _rtd.range==='today'?[t,t]:_rtd.range==='week'?[b(6),t]:_rtd.range==='month'?[t.slice(0,8)+'01',t]:[_rtd.from||RTD_FROM,_rtd.to||t];
}
function _rtdPastView(){
  const pick=(id,t)=>_rtdBtn('rtd-tog',t,()=>{_rtd.range=id;_rtd.shown.past=0;_rtdAgain();},{'aria-pressed':String(_rtd.range===id),id:'rtd-r-'+id});
  const date=(k,l)=>{const i=_rtdEl('input','rtd-in',[],{type:'date',id:'rtd-'+k,min:RTD_FROM,max:rtdDay(Date.now())});i.value=_rtd[k];i.onchange=()=>{_rtd[k]=i.value;_rtdAgain();};return _rtdEl('label','rtd-date',[l,i]);};
  const out=[_rtdEl('div','rtd-bar',[pick('today','Today'),pick('week','7 days'),pick('month','This month'),pick('dates','Dates')].concat(_rtd.range==='dates'?[date('from','From'),date('to','To')]:[]))],s=_rtdState('past','the checks');if(s)return out.concat(s);
  const S=_rtdSpan(),all=_rtdHeld().filter(c=>c.checkedDay>=S[0]&&c.checkedDay<=S[1]).sort((a,b)=>b.checkedAt-a.checkedAt),l=all.filter(c=>_rtdFits('past',c.cn,c.order,c.checkedByName,c.lines.map(x=>x.sku+' '+x.title).join(' '))),live=l.filter(c=>c.status==='checked'),n=k=>live.reduce((a,c)=>a+c.lines.reduce((t,x)=>t+x[k],0),0);
  if(all.length>8)out.push(_rtdSearch('past','Find a number, an order or a product'));
  if(!l.length)return out.concat(_rtdEmpty(all.length?'Nothing fits that.':'No box was checked in these days.'));
  out.push(_rtdEl('div','rtd-nums',[[live.length,live.length===1?'box':'boxes'],[n('good'),'good'],[n('bad'),'damaged'],[n('miss'),'missing']].map(x=>_rtdEl('span','rtd-num',[_rtdEl('b','',x[0]),x[1]]))));
  const m=_rtdMore('past',l,c=>{const q=k=>c.lines.reduce((t,x)=>t+x[k],0),x=c.lines.filter(y=>y.extra&&c.listed).length,gone=c.status!=='checked';return _rtdEl('li','rtd-row'+(gone?' gone':''),[_rtdId2(c.cn,c.order),_rtdMute(`${_rtdWhen(c.checkedAt)}, ${c.checkedByName||c.checkedBy}`),_rtdEl('span','rtd-tags',[gone?_rtdTag('','Taken back'):'',q('good')?_rtdTag('ok',q('good')+' good'):'',q('bad')?_rtdTag('warn',q('bad')+' damaged'):'',q('miss')?_rtdTag('bad',q('miss')+' missing'):'',x?_rtdTag('bad','Not in the order'):'']),_rtdBtn('','Open',()=>rtdOpen(c.cn))]);});
  out.push(_rtdList('',m.rows),m.more);if(_rtd.full.past)out.push(_rtdNote('warn',`Only ${_RTD_BACK} boxes are shown. Choose fewer days.`));
  return out;
}

/* ── the page ── */
const _rtdScan=scbBox({id:'rtd-scan',get:()=>_rtd.q0,set:v=>{_rtd.q0=v;},on:()=>true,go:()=>{const q=_rtd.q0,i=document.getElementById('rtd-scan'),at=_rtd.keyAt||performance.now();_rtdScan.reset();_rtd.keyAt=0;_rtd.q0='';if(i)i.value='';return rtdTake(q,at);}});
const _rtdHere=()=>!!document.getElementById('rtd-body');
const _rtdTyping=()=>/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||'');
const _rtdScroller=()=>document.scrollingElement||document.documentElement||{};
function _rtdFocus(){const i=document.getElementById('rtd-scan');if(i&&!(typeof matchMedia==='function'&&matchMedia('(pointer:coarse)').matches))i.focus({preventScroll:true});}   // on a phone the keyboard would cover the list
function _rtdSaid(){
  const l=[],W=rtdWaiting(),n=W.filter(x=>!x.bad).length,m=_rtd.msg;
  if(m)l.push(_rtdNote(m.kind,m.text,m.kind==='ok'?null:[m.kept&&n?_rtdBtn('quiet','Send now',()=>rtdSendWaiting()):_rtdBtn('quiet','Close',()=>{_rtdSay('');_rtdPaint();})]));
  if(n&&!(m&&m.kept&&n===1))l.push(_rtdNote('warn',`Not saved yet: ${n} ${n===1?'check waits':'checks wait'} on this device for the internet.`,[_rtdBtn('quiet','Send now',()=>rtdSendWaiting())]));
  W.filter(x=>x.bad).forEach(x=>l.push(_rtdNote('bad',`${x.cn}: not saved. ${x.bad}`,[_rtdBtn('quiet','Look at the box',()=>{const e=x.e;_rtdDrop(e.sid);const c=_rtd.ck.get(x.cn);_rtdPut(x.cn,{seen:c?c.rev:0,holds:e.holds,listed:e.listed,only:e.only,lines:e.lines,note:e.note});rtdOpen(x.cn);}),_rtdBtn('quiet','Forget mine',()=>{_rtdDrop(x.e.sid);_rtdPaint();})])));
  if(_wrt.den.state==='error')l.push(_rtdNote('bad','The list of Babar products could not be read, so no box can be received.',[_rtdBtn('quiet','Try again',()=>wrtLoadDenim().then(_rtdPaint))]));
  return l;
}
function _rtdCounts(){
  const ok=k=>_rtd.loaded[k]&&!_rtd.err[k],c={scan:_wrtSticky(_wrt.rs)?1+_wrt.waiting.length:null,todo:ok('todo')?_rtdTodoRows().length:null,back:ok('back')?_rtdBackRows().length:null,tu:ok('tu')?_rtdTuList().reduce((a,r)=>a+Math.abs(r.n),0):null,bad:ok('bad')?rtdQcRows(_rtdHeld().filter(x=>x.qcDue)).length:null,past:null};
  return c;
}
/* Everything under the scan box. The box itself is never drawn again while somebody uses it; the cursor in another field stays where it was. */
function _rtdPaint(){
  _rtdQcPaint();
  const body=document.getElementById('rtd-body');if(!body)return;
  const put=(id,l)=>{const n=document.getElementById(id);while(n.firstChild)n.removeChild(n.firstChild);l.forEach(x=>{if(x)n.appendChild(x);});},f=document.activeElement,id=f&&f.id||'',at=f&&f.selectionStart,i=document.getElementById('rtd-scan'),ref=document.getElementById('rtd-refresh'),b=_rtd.box,busy=Object.keys(_rtd.busy).length>0;
  if(i&&i.value!==_rtd.q0)i.value=_rtd.q0;
  ref.disabled=busy;ref.textContent=busy?'Reading':'Refresh';
  put('rtd-said',_rtdSaid());
  const n=_rtdCounts();
  put('rtd-tabs',b?[]:_RTD_TABS.map(t=>_rtdBtn('rtd-tog',[_rtdEl('span','rtd-long',t[1]),_rtdEl('span','rtd-short',t[2]),n[t[0]]===null?'':_rtdEl('span','rtd-count'+(t[0]==='scan'?' hot':''),n[t[0]])],()=>_rtdGo(t[0]),{'aria-pressed':String(_rtd.tab===t[0]),id:'rtd-t-'+t[0]})));
  put('rtd-body',b?_rtdBoxView(b):{scan:_rtdScanView,todo:_rtdTodoView,back:_rtdBackView,tu:_rtdTuView,bad:_rtdBadView,past:_rtdPastView}[_rtd.tab]());
  const k=id&&id!=='rtd-scan'&&document.getElementById(id);if(k&&k!==document.activeElement&&k.focus){k.focus({preventScroll:true});if(typeof at==='number'&&k.setSelectionRange)try{k.setSelectionRange(at,at);}catch(e){}}
}
function _rtdGo(t){
  Object.assign(_rtd,{tab:t,msg:null,act:'',why:'',fresh:''});
  if(t==='todo'||t==='back'||t==='past')_rtdLoad(t);
  if(t==='tu'){_rtdLoad('tu');_rtdLoad('tuPast');_rtdBars();}
  if(t==='bad'){_rtdLoad('bad');_rtdLoad('qcPast');_rtdBars();}
  _rtdPaint();
}
const _rtdPerson=()=>{if(_rtd.of!==_wrtU()){_rtd=_rtdNew();_rtd.of=_wrtU();}};   // another person signed in: nothing of the last one stays
function rtdRender(host){
  while(host.firstChild)host.removeChild(host.firstChild);
  if(!rtdCanSee()){host.appendChild(_rtdEl('div','empty','Returns is for the warehouse, Mustafa and the owners.'));return;}
  _rtdPerson();
  const i=_rtdEl('input','rtd-in',[],{id:'rtd-scan',type:'text',autocomplete:'off',autocapitalize:'characters',spellcheck:'false',enterkeyhint:'go',placeholder:'Scan a box or a piece','aria-label':'Scan the label of a box, or a piece. You can also type an order number'});
  i.value=_rtd.q0;i.oninput=()=>_rtdScan.input(i);i.onkeydown=ev=>{_rtd.keyAt=ev.timeStamp||performance.now();_rtdScan.key(ev,i);};i.onblur=()=>_rtdScan.cancel();
  host.appendChild(_rtdEl('div','rtd rtd-page grvy-studio',[_rtdEl('div','rtd-top',[i,_rtdBtn('','Refresh',rtdRefresh,{id:'rtd-refresh'}),_rtdEl('div','rtd-said',[],{id:'rtd-said',role:'status'})]),_rtdEl('div','rtd-tabs',[],{id:'rtd-tabs',role:'group','aria-label':'Which list'}),_rtdEl('div','rtd-body',[],{id:'rtd-body'})]));
  _rtdPaint();if(!_rtdTyping())_rtdFocus();
  if(_wrt.den.state==='idle'&&_wrtHavePd())wrtLoadDenim().then(_rtdPaint);   // the first scan needs it
  ['todo','tu','bad'].forEach(k=>_rtdLoad(k));
  if(rtdWaiting().some(x=>!x.bad))rtdSendWaiting();
}
function rtdSectionHTML(){setTimeout(()=>{const h=document.getElementById('rtd-host');if(h)rtdRender(h);},0);return'<div id="rtd-host"></div>';}

if(rtdOn()){
  window.addEventListener('popstate',()=>{
    if(_rtd.skip){_rtd.skip=0;if(_rtd.box)history.pushState({rtd:1},'');return;}        // our own step back came after the next box was opened
    if(_rtd.box&&_rtdHere())_rtdLists(true);
  });
  window.addEventListener('online',()=>{if(rtdWaiting().some(x=>!x.bad))rtdSendWaiting();});
  /* A scanner types wherever the page is: with no field in use the key goes to the scan box, and a scan into another field or onto a button is taken out of it again (js/scan-box.js). */
  document.addEventListener('keydown',ev=>{
    const i=document.getElementById('rtd-scan');
    if(i&&!_rtdTyping()&&ev.key&&ev.key.length===1&&ev.key!==' '&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey)i.focus();
  });
  scbCatch({takes:(code,el)=>_rtdHere()&&!!(el&&el.id!=='rtd-scan'&&el.closest&&el.closest('.rtd')),go:code=>rtdTake(code,performance.now())});
}

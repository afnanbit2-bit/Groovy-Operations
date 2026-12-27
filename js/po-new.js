/* po-new.js: New PO, the screen where Afnan, Ammar and Mustafa make a PO, and change one that is still a draft. It opens on what to make next (js/po-suggest.js); a product that is
   picked opens the form beside that list. The form needs a PC, a phone shows the list. Look: css/workbench.css. Prefix: pon.
   Its rules (what comes in, what stops a save, the fields of the PO, the words of the selling panel) are in js/po-work-core.js. Products come only from the Product Library
   (js/product-library.js); approving uses its own save. The PO is written by poCreateDraft (js/po-flow-create.js), a change by ponSaveEdit here. The selling numbers come from
   stkPlanNow (js/stock-plan-data.js): nothing is counted here. Document fields, dialogs, notices: docs/claude/po-flow.md, "New PO". */
/* What one PO sheet prints. Pure: every value comes from the PO. o: {now, by, bars, state} */
function ponSheet(po,o){
  const on=PON_SZ.filter(z=>_ponNum(po.sizes&&po.sizes[z])),w=PON_WORK.filter(([k])=>po.work&&po.work[k]).map(k=>k[1]).join(', '),day=s=>/^\d{4}-\d\d-\d\d$/.test(s||'')?s.split('-').reverse().join('/'):'',c=po.sizeChart;
  return{id:po.id,documentNumber:po.id,barcode:o.bars||null,priority:po.priority||'normal',sample:po.poType==='sample',state:o.state,name:po.name,code:po.code,fabric:po.fabric,colour:po.colour,roll:po.poType==='sample'?po.sampleRoll||'':'',
    work:w||'None',due:day(po.dueDate),sizes:on.map(z=>[z,_ponNum(po.sizes[z])]),total:_ponNum(po.qty),chart:c?(c.rows||[]).map(r=>[r.m,on.map(z=>r.v&&r.v[z]||'')]):[],chartImg:c&&!(c.rows||[]).length?_plibImg(c.img,1000):'',
    notes:po.notes||'',version:po.sheetVersion||1,printed:day(_poPktDay(o.now)),by:o.by||'',productImage:_plibImg(po.imgFront,700)};
}

/* ── writing ── */
const _ponStop=t=>Object.assign(new Error(t),{say:t});
const _ponOff=()=>typeof navigator!=='undefined'&&navigator.onLine===false;
/* One PO as the server has it now, or null. Throws when only the copy on this device answered. */
async function _ponLive(key){
  const s=await getDoc(doc(db,'pos',key));if(s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');
  return s.exists()?Object.assign({},s.data(),{fbKey:key}):null;
}
function _ponHold(po,key){   // the list of this page gets the PO that was read just now (null: it is not there any more)
  const k=key||po.fbKey,i=allPOs.findIndex(p=>(p.fbKey||p.id)===k);
  if(i<0){if(po)allPOs.unshift(po);}else if(po)allPOs[i]=po;else allPOs.splice(i,1);
  _plibM=null;
}
/* The new-style POs of one product. One read for each of them, at least one. */
async function _ponPosOf(code){
  const s=await getDocs(query(collection(db,'pos'),where('code','==',code),where('flow','==',2)));if(s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');
  return s.docs.map(d=>Object.assign({},d.data(),{fbKey:d.id}));
}
/* The open new-style POs: one read for each, and one more for each that this page still holds as open and that is not open any more. Older POs are never on order, so they are not read. */
async function _ponPosNow(){
  if(!_plibPosOk()){await _ponPosAll();if(!_plibPosOk())throw new Error('the PO list did not load');return;}
  const at=['reserved','in_production'],key=p=>p.fbKey||p.id,s=await getDocs(query(collection(db,'pos'),where('flow','==',2),where('poStatus','in',at)));
  if(s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');
  const on=new Set(s.docs.map(d=>d.id)),gone=allPOs.filter(p=>p.flow===2&&at.includes(p.poStatus)&&!on.has(key(p))).map(key),now=await Promise.all(gone.map(_ponLive));
  s.docs.forEach(d=>_ponHold(Object.assign({},d.data(),{fbKey:d.id})));gone.forEach((k,i)=>_ponHold(now[i],k));
}
async function _ponPosAll(){   // the whole PO list again, when it did not load (js/pos.js)
  if(_posLoadAt===null)return;                                               // it is still being read
  const bad=await _posRunLoads(_POS_LOADS.filter(j=>j.name==='pos'));
  _posLoadFailed=[...(_posLoadFailed||[]).filter(n=>n!=='pos'),...bad.map(b=>b.job.name)];_plibM=null;
}
async function _ponArticle(tx,code){   // the saved record, now: the copy on this device can be old
  const s=await tx.get(doc(db,'articles',code)),a=s.exists()?s.data():null;
  if(!plibApproved(a))throw _ponStop('This product is not approved any more. Look at it in the Product Library. Nothing was saved.');
  if(a.active===false)throw _ponStop('This product is retired now. Nothing was saved.');
}
async function _ponExtra(S,F){   // the printing recipe and the suggestion of today
  const w=S.work;let r=null;
  if(w.printing||w.embroidery){
    if(!printingDataLoaded)try{await loadPrintingData();}catch(e){console.warn('[new po] recipes:',e&&e.message);}
    const is=(a,b)=>String(a||'').toLowerCase()===String(b||'').toLowerCase();
    r=allRecipes.find(x=>is(x.articleCode,F.code))||allRecipes.find(x=>x.articleName&&is(x.articleName,F.name))||null;
  }
  const v=_ponSellNow(F.code);
  return{emb:ponEmb(w,F,r,_lookupRate(F.code)),sug:v&&v.use?{qty:v.use.qty,date:v.use.date}:null};
}
/* Make the PO. Pressed again after a lost answer it finds the PO of the first try (S.tried, S.tryId) instead of making a second one; what was typed after that try is saved as a change. */
async function ponCreate(S,F){
  const kept=_ponRead(_ponPlace&&_ponPlace.key);if(kept&&kept.tryId===S.tryId)S.tried=[...new Set([...S.tried,...kept.tried])];   // this tab holds the form's lock, so what is saved is the last word
  const x=await _ponExtra(S,F),f=ponFields(S,F,x),known=['name','code','qty','sizes','ratio','fabric','notes','imgFront','imgBack','jobCopies','embellishment'],input={extra:{sheetVersion:1,tryId:S.tryId}};
  Object.keys(f).forEach(k=>{(known.includes(k)?input:input.extra)[k]=f[k];});
  if(S.from)input.extra.suggestedFrom=S.from;
  const r=await poCreateDraft(input,{tried:S.tried,onTry:id=>{if(!S.tried.includes(id))S.tried.push(id);_ponKeep();},check:tx=>_ponArticle(tx,F.code)});
  if(!r.ok||!r.again)return r;
  const moved=(po,why)=>({ok:false,code:'moved',id:r.id,po,error:why+' Nothing was saved now, and what you typed is still here.'}),why=ponMoved(r.po,r.po.editTry===S.tryId);
  if(why)return moved(r.po,why);                                             // somebody worked on it since: it is never written over
  if(ponSame(r.po,f))return r;
  const e=await ponSaveEdit(S,F,{id:r.id,ver:r.po.sheetVersion});
  if(e.ok)return Object.assign({},r,{po:e.po});
  if(e.po&&ponMoved(e.po))return moved(e.po,ponMoved(e.po));
  return{ok:false,code:'half',id:r.id,po:r.po,error:`${r.id} was already saved by your first try. What you changed after that is not on it. ${e.error}`};
}
/* Save a change of a draft. One transaction: refused when cutting has started or when somebody saved a newer version (code 'other', with that version in po).
   The PO as it was goes into the saved form before the write does: when the answer is lost, the next press still knows what changed and who must be told. */
async function ponSaveEdit(S,F,o){
  const key=o?o.id:S.edit,ver=o?o.ver:S.ver;
  if(!poCanCreateNow())return{ok:false,error:'Only Afnan, Ammar and Mustafa change a PO.'};
  if(_ponOff())return{ok:false,error:'No connection. Nothing was saved. Your form is kept.'};
  try{
    const x=await _ponExtra(S,F),f=ponFields(S,F,x);let out=null;
    await runTransaction(db,async tx=>{
      const ref=doc(db,'pos',key),s=await tx.get(ref),was=s.exists()?s.data():null;
      if(!was)throw _ponStop('This PO is not there any more. Nothing was saved.');
      if(!ponDraft(was))throw _ponStop(was.poStatus==='cancelled'?'This PO is cancelled. Nothing was saved.':PON_STARTED+' Nothing was saved.');
      if(was.code===f.code)Object.assign(f,{name:was.name,imgFront:was.imgFront,imgBack:was.imgBack,sizeChart:was.sizeChart||f.sizeChart});   // the PO keeps the details it was made with
      const again=was.editTry===S.tryId,old=again&&S.before||Object.assign(ponSlim(was),{printed:ponPrinted(was)});   // old: what people last knew
      if(was.sheetVersion!==ver&&!again)throw Object.assign(_ponStop(PON_OTHER),{po:was});
      if(again&&ponSame(was,f)){out={was:old,po:was,list:ponChanges(old,was)};return;}         // the answer of the first try was lost: it is saved
      if(was.code!==f.code)await _ponArticle(tx,f.code);
      const now=Date.now(),ch=Object.assign({},f,{sheetVersion:was.sheetVersion+1,editTry:S.tryId,editedBy:session.name,editedAt:new Date(now).toISOString()});
      const list=ponChanges(was,f),h=phBuildHistoryRow({type:'po_edited',from:'version '+was.sheetVersion,to:'version '+ch.sheetVersion,data:{changes:list.join(', ').slice(0,900)}},{u:session.u,name:session.name,now});
      if(h.error)throw new Error(h.error);
      S.before=old;_ponKeep();
      tx.update(ref,ch);tx.set(doc(db,'pos',key,'history',h.id),h.data);
      out={was:old,po:Object.assign({},was,ch),list:ponChanges(old,f)};
    });
    const held=allPOs.find(p=>(p.fbKey||p.id)===key);if(held)Object.assign(held,out.po);
    return Object.assign({ok:true,id:out.po.id,ver:out.po.sheetVersion,printed:out.was.printed||ponPrinted(out.po)},out);
  }catch(e){
    if(e&&e.say)return Object.assign({ok:false,error:e.say},e.po?{code:'other',po:Object.assign({},e.po,{fbKey:key})}:{});
    console.warn('[new po] change:',e);
    return{ok:false,error:e&&e.code==='permission-denied'?'The app did not allow this change. Nothing was saved. Cutting may have started.':'The answer did not come back, so it is not known if the change was saved. Check your connection and press Save changes again: it is not saved twice. Your form is kept.'};
  }
}
/* Who is told. Each one is [who, words when it failed, work]. One that fails never touches the PO; pressed again, the same bell is written again, not a second one. */
const _ponBell=(po,to,kind,title,message,actionUrl,hot)=>{const id=['pon',po.id,kind].join('-');return setDoc(doc(db,'hrm_notifications',id),{id,type:'po_new',source:'po_new',title,message,forUser:to,forRole:'',relatedTo:po.id,createdAt:Date.now(),readBy:[],priority:hot?'high':'normal',actionRequired:true,actionUrl});};
function ponTell(po,F,ed){
  const L=[],url='#library/p/'+encodeURIComponent(po.code)+'/trims',bell=(to,kind,...x)=>_ponBell(po,to,kind+(ed?'-v'+po.sheetVersion:''),...x);
  const what=`${po.name} (${po.code}), ${po.qty} pieces`,moved=!ed||ed.was.qty!==po.qty||ed.was.code!==po.code||_ponStr(ed.was.sizes)!==_ponStr(po.sizes);
  if(moved)L.push(['Raees','the store',async()=>{
    let tpl=null,r=null;
    if(F.trims!==false){const s=await getDocs(query(collection(db,'trim_templates'),where('productCode','==',po.code))),d=s.docs[0];if(d&&(d.data().items||[]).length)tpl=Object.assign({},d.data(),{_id:d.id});}
    const had=ed&&!tpl&&(await getDoc(doc(db,'po_issue_requests','PIR-'+po.id))).exists();
    if(tpl||had)r=await _createPoIssueRequest({id:po.id,name:po.name,code:po.code,qty:po.qty,sizes:po.sizes},tpl||{items:[],productName:po.name});
    const go=tpl?'po-issue-detail:PIR-'+po.id:url,list=ed?ed.list.join(', '):'';
    if(r&&r.state==='issued')return bell('raees','store',`${po.id} changed after trims were given out`,`${what}. Changed: ${list}. The request was not counted again: check what to give out or take back.`,'po-issue-detail:PIR-'+po.id,true);
    if(!tpl)return bell('raees','store',`${po.id}: add the trims list`,`${what}. This product has no trims list yet.${ed?' Changed: '+list+'.':''}`,url,true);
    return bell('raees','store',ed?`${po.id} changed: trims counted again`:`Trim issue needed: ${po.id}`,`${what}. ${ed?'Changed: '+list+'. ':''}${r.items} items to give out.${r.short?` ${r.short} not enough in stock.`:''}${r.note?' '+r.note:''}`,go,true);
  }]);
  if(ed?!ed.was.oversell&&po.oversell:po.oversell)L.push(['Mustafa','Mustafa',()=>bell('mustafa','tu',`Put ${po.id} up early in TU`,`${what}. It is for overselling: ${PON_SZ.filter(z=>po.sizes[z]).map(z=>z+' '+po.sizes[z]).join(', ')}.`,'po-registry',true)]);
  if(ed&&ed.was.oversell&&(!po.oversell||moved))L.push(['Mustafa','Mustafa',()=>bell('mustafa','tu',po.oversell?`${po.id} changed: check it in TU`:`${po.id} is no longer for overselling`,`${what}. Changed: ${ed.list.join(', ')}.`,'po-registry',true)]);
  if(ed&&ed.list.length&&(ed.printed||ed.was.qty!==po.qty||_ponStr(ed.was.sizes)!==_ponStr(po.sizes)))L.push(['Kashif','Kashif',()=>bell('uzaib','cut',`${po.id} changed, version ${po.sheetVersion}. Print the new sheet.`,`${what}. Changed: ${ed.list.join(', ')}.`,'prod-ops',true)]);
  return L;
}
/* A PO of this form was cancelled (cancelPO, js/pos.js, after it is saved). Gives what to say about a bell that failed, or ''. Waits 8 seconds at most: the cancel is done already. */
async function ponTellCancel(po){
  if(!ponOwns(po))return'';
  const n=_ponNum(po.qty),what=`${po.name} (${po.code}), ${n} pieces. Cancelled by ${session.name}.`,L=[['Raees',()=>_ponBell(po,'raees','off-store',`${po.id} was cancelled`,`${what} If trims were set aside for it, put them back.`,'po-registry',true)]];
  if(po.oversell)L.push(['Mustafa',()=>_ponBell(po,'mustafa','off-tu',`${po.id} was cancelled. Take its ${n} pieces off in TU.`,what,'po-registry',true)]);
  const bad=(await Promise.all(L.map(async j=>{let t;try{if(_ponOff())throw new Error('no connection');await Promise.race([j[1](),new Promise((_,no)=>{t=setTimeout(()=>no(new Error('no answer')),8000);})]);return'';}catch(e){console.warn('[new po] cancel notice:',e&&e.message);return j[0];}finally{clearTimeout(t);}}))).filter(Boolean);
  return bad.length?`${bad.join(' and ')} could not be told. Tell ${bad.length>1?'them':'him'} yourself.`:'';
}

/* ── the selling numbers ── */
let _ponSellRun=null,_ponSellR={st:'load',wait:true,why:'The stock and the sales are loading.'},_ponSeeded='';
/* Loads what the selling panel needs, once: the library copy, then Inventory Intel's own load (from its device copy when there is one), the POs this page holds, the stock history.
   Draws nothing and never rejects. Gives {st:'ok',plan}, or {st, why, again} when there are no numbers. Inventory Intel's own screen does the check for newer numbers. */
function ponSellLoad(){
  if(_ponSellRun)return _ponSellRun;
  _ponSellRun=(async()=>{
    const no=(st,why,again)=>({st,why,again:!!again});
    if(!stkpCan())return no('no','These numbers are for the three who plan production.');
    await stkLibrary();
    for(let i=0;i<4&&!_siLoaded&&(!i||!_siLoadError&&!_siOff.nocopy&&currentPage==='po-create');i++)await loadShopifyData();   // changing the page ends the wait, not the reads: follow them again
    if(!_siLoaded)return no('fail',_siLoadError?'The stock and the sales could not be loaded.':'There is no copy of the stock and the sales on this device, and no connection.',true);
    await _siFullFromCopy();   // the older sales, when this device has them
    const sig=_plibPosOk()?powPoSig(allPOs):'';if(sig&&sig!==_ponSeeded){_ponSeeded=sig;_plibM=null;siPoSeed(allPOs);}   // a PO was made or changed
    let r=null;
    for(let i=0;i<6;i++){
      r=stkpState();
      if(r.st==='ask'){await stkLibrary();await new Promise(f=>setTimeout(f,0));}
      else if(r.st==='hist')await(_siHistPromise||_siAxEnsureHistory());
      else if(r.st==='nolib'&&_plibRun)await _plibRun;                             // a new device: the library is still being read
      else break;
    }
    return r.st==='ok'?{st:'ok',plan:r.plan,part:_siLinesPartial()}:r.st==='nostock'?no('nostock',"Today's stock count from Shopify is not here yet."):r.st==='nolib'?no('nolib','The Product Library is not on this device yet.',true)
      :r.st==='few'?no('few',`Only ${r.plan.state.sizeDays} of the last ${STK.inStock} days have a stock count by size, and ${STKD_KNOWN} are needed.`):r.st==='broken'?no('broken','The count could not be made.',true):no('histerr','The stock history could not be read.',true);
  })().catch(e=>{console.warn('[new po] selling numbers:',e&&e.message);return{st:'fail',why:'The stock and the sales could not be loaded.',again:true};}).then(r=>{_ponSellR=r;_ponSellRun=null;return r;});
  return _ponSellRun;
}
/* Try again: a stock history that could not be read is only read again when it is asked for. */
const ponSellAgain=async()=>{if(_ponSellR.st==='histerr')await _siAxEnsureHistory(true);return ponSellLoad();};
/* When the stock was counted: [time in ms, in words], or null. A count without a time is taken as the end of its day. */
function ponStockAt(){
  const s=_siLoaded&&_siSnapshot;if(!s)return null;
  const t=_siAxSnapMs(s.snapshot_at),d=t==null&&s.date?Date.parse(s.date+'T23:59:59+05:00'):NaN;
  return t!=null?[t,_siFrFmt(t)]:isNaN(d)?null:[d,s.date.split('-').reverse().join('/')];
}
/* The two Refresh buttons, above the list and in the selling panel: the open POs, and Inventory Intel's own refresh (five small reads, then only what is newer in Shopify's copy). Never rejects. */
let _ponFresh={run:null,say:'',bad:false};
function ponRefresh(){
  const X=_ponFresh;if(X.run)return X.run;
  X.run=(async()=>{
    let r={},say='',bad=false,po='';const sig=powPoSig(allPOs);
    if(_ponOff()){say='No connection. The numbers stay as they are.';bad=true;}
    else{
      const pos=_ponPosNow().catch(e=>{console.warn('[new po] open POs:',e&&e.message);po='The open POs could not be read, so the pieces on order can be old. Try again.';});
      if(_siLoaded)try{r=await siRefresh({anywhere:true});}catch(e){console.warn('[new po] refresh:',e&&e.message);r={error:'x'};}
      await pos;
      bad=!!r.error||!!(r.failed&&r.failed.length);
      say=bad?'The new numbers could not be read, so these are the old ones. Try again.':r.read?r.read.length||powPoSig(allPOs)!==sig?'Updated just now.':po?'':'Checked just now: there is nothing newer.':r.skipped==='busy'?'The numbers are being read already.':'';
      if(po){say=(say+' '+po).trim();bad=true;}
    }
    await ponSellLoad();
    Object.assign(X,{run:null,say,bad});
    if(_ponHere())_ponDraw();spoPaint();
  })();
  X.say='';if(_ponHere())_ponSell();spoPaint();
  return X.run;
}
function ponFreshHtml(now,id){   // the date and time of the stock numbers, a warning when they are old, and Refresh
  const X=_ponFresh,t=ponStockAt();if(!t&&!X.run)return'';
  return`<div class="wb-fresh"><span>${t?`Stock numbers of <b>${_ponEsc(t[1])}</b>`:'Reading the numbers'}</span><button type="button" class="wb-link" id="${id}" data-do="fresh"${X.run?' aria-disabled="true"':''}>${X.run?'Reading':'Refresh'}</button></div>`
    +(t&&powOld(t[0],now)?'<p class="wb-note warn" role="status"><b>These numbers are more than 24 hours old.</b> Press Refresh before you use them.</p>':'')+(X.say?`<p class="wb-small${X.bad?' wb-err':' wb-mute'}" role="status">${_ponEsc(X.say)}</p>`:'');
}
const _ponSellNow=(code,F)=>code?ponSell(_ponSellR,code,F&&F.first!==null?F.open:null):null;

/* ── the form on this device ──
   One form belongs to one tab. Each tab has a place of its own in this browser's storage, groovy-pon:<user>:<place>, and holds its lock while it is open.
   A place whose tab is gone is taken over with the form in it; a second open tab starts a form of its own. So two tabs never save the same form. */
let _ponS=null,_ponPlace=null,_ponBusy=false,_ponKeepBad=false,_ponDone=null,_ponToastT=0,_ponAsk=null,_ponLayer=null,_ponBack=null,_ponPdf='';
const _PON_BEAT=5000,_PON_GONE=150000;                                       // without locks: a tab says it is there every 5 seconds; a browser slows a hidden tab to once a minute
function _ponLock(key){   // a function that gives the lock back, or null when another tab has it
  const L=typeof navigator!=='undefined'&&navigator.locks;if(!L)return Promise.resolve(_ponBeat(key));
  return new Promise(ok=>{
    let free;const held=new Promise(r=>{free=r;});
    try{L.request(key,{ifAvailable:true},l=>{if(!l){ok(null);return;}ok(free);return held;}).catch(()=>ok(_ponBeat(key)));}catch(e){ok(_ponBeat(key));}
  });
}
function _ponBeat(key){   // a browser without locks, or a closed frame that may not use them
  const k=key.replace('groovy-pon:','groovy-pon-tab:'),me=_ponNew(),get=()=>{try{return JSON.parse(localStorage.getItem(k));}catch(e){return null;}},put=()=>{try{localStorage.setItem(k,JSON.stringify({me,at:Date.now()}));}catch(e){}};
  const w=get();if(w&&Date.now()-w.at<_PON_GONE)return null;
  put();
  const off=()=>{clearInterval(t);const x=get();if(x&&x.me===me)try{localStorage.removeItem(k);}catch(e){}};
  const t=setInterval(()=>{const x=get();if(x&&x.me!==me){clearInterval(t);_ponPlace=null;_ponS=null;if(_ponHere())renderPage('po-create');return;}put();},_PON_BEAT);   // this tab slept, and another one took the form: start another
  if(window.addEventListener)window.addEventListener('pagehide',off);
  return off;
}
const _ponRead=key=>{try{const s=JSON.parse(localStorage.getItem(key));return s&&s.v===1&&s.tryId?s:null;}catch(e){return null;}};
/* The place of this tab: its own again after a refresh, else one that a closed tab left (the newest first), else a new one. */
function _ponMine(){
  const u=session.u,was=_ponPlace;if(was&&was.u===u)return was.run;
  if(was&&was.free)was.free();
  const P=_ponPlace={u,key:'',free:null};_ponS=ponBlank();
  P.run=(async()=>{
    const pre='groovy-pon:'+u+':',L=[];let own='',free=null,key='',s=null;
    try{own=sessionStorage.getItem('groovy-pon');}catch(e){}
    try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i),x=k&&k.startsWith(pre)&&_ponRead(k);if(x)L.push([k,x.at||0]);}}catch(e){}
    for(const [k] of L.sort((a,b)=>(b[0]===own)-(a[0]===own)||b[1]-a[1])){free=await _ponLock(k);s=free&&_ponRead(k);if(s){key=k;break;}if(free)free();}
    if(!key){key=pre+_ponNew();free=await _ponLock(key);}
    if(_ponPlace!==P){if(free)free();return;}
    Object.assign(P,{key,free});if(s)_ponS=Object.assign(ponBlank(s.tryId),s,{on:!!s.on&&key===own});   // a refresh stays in the form; the work of a closed tab waits above the list
    try{sessionStorage.setItem('groovy-pon',key);}catch(e){}
  })();
  return P.run;
}
const _ponState=()=>{_ponMine();return _ponS;};
function _ponKeep(){const P=_ponPlace;if(!P||!P.key)return;_ponS.at=Date.now();try{localStorage.setItem(P.key,JSON.stringify(_ponS));_ponKeepBad=false;}catch(e){_ponKeepBad=true;}}
function _ponPutS(s){const owe=_ponS?_ponS.owe:[];return _ponS=Object.assign(s,{owe});}   // another form in this tab. The notices that did not go out yet stay
function _ponShut(){if(_ponS.dirty){_ponS.on=false;_ponKeep();}else _ponWipe();}   // back to the list: what was typed waits, a form that nobody touched is dropped
/* Another page was opened (renderPage, js/shared.js; openPODetail, js/pos.js). */
function ponLeave(){spoStop();spoReset();if(_ponS&&_ponS.on)_ponShut();}
function _ponWipe(){_ponPutS(ponBlank());_ponTidy();}
function _ponTidy(){if(!_ponPlace||!_ponPlace.key)return;if(_ponS.dirty||_ponS.code||_ponS.owe.length)_ponKeep();else try{localStorage.removeItem(_ponPlace.key);}catch(e){}}
const _ponIt=()=>{const S=_ponState();return S.code&&_plibD&&(_plibD.art||_plibD.shop)?_plibModel().by.get(S.code)||null:null;};
const _ponOwn=()=>{const S=_ponS;return!!(S.edit&&S.own&&S.code===S.editCode);};
const _ponF=()=>{
  const it=_ponIt(),S=_ponS,o={pos:_plibPosOk(),now:Date.now(),not:S.edit};
  return it?ponKept(S,ponFacts(it,o)):_ponOwn()?ponKept(S,ponFacts(ponOwnItem(S,allPOs.filter(p=>p.code===S.code&&p.poStatus!=='cancelled')),o)):null;
};
const _ponPool=()=>_plibD&&(_plibD.art||_plibD.shop)?_plibModel().items.filter(i=>i.code&&!i.ret&&!_plibCap(i)&&i.group!==_PLIB_OLD&&i.group!=='Not a garment'):[];

/* ── the screen ── */
const _ponE=k=>document.getElementById('pon-'+k),_ponEsc=s=>_plibEsc(s);
const _ponTabs=(k,label,opts,req)=>`<span class="wb-lab" id="pon-l-${k}">${label}</span><div class="wb-tabs" id="pon-${k}" data-tabs="${k}" style="--n:${opts.length}" role="radiogroup"${req?' aria-required="true"':''} aria-labelledby="pon-l-${k}"><span class="wb-pill" hidden></span>${opts.map(([v,t])=>`<button type="button" role="radio" data-v="${v}">${t}</button>`).join('')}</div>`;
const _ponErr=k=>`<p class="wb-err" id="pon-e-${k}" role="alert"></p>`;
let _ponWas={};
function renderPOCreate(){   // what renderPage puts on the page; ponStart fills it
  _ponWas=_ponHere()?{f:(document.activeElement||{}).id||'',lay:_ponLayer?_ponLayer.id:''}:{};   // the page can be drawn again while someone types (the PO list arrived)
  if(!session.canPO||!poCanCreateNow())return'<div class="empty">Not authorized to create POs.</div>';
  if(!poFlowIsPc())return`<div class="wb" id="pon"><div class="wb-page pon-page"><p class="wb-note" id="po-create-pc-note"><b>Creating a PO needs a computer.</b> Nothing can be saved from this screen on a phone or tablet.</p>${spoShell()}</div></div>`;
  return`<div class="wb" id="pon"><div class="wb-page pon-page">
  <div class="pon-head"><button type="button" class="wb-btn wb-press" id="pon-back" data-do="back"><span aria-hidden="true">←</span> Back to all suggestions</button><button type="button" class="wb-btn wb-press" id="pon-sugs" data-do="sugs" aria-expanded="false" aria-controls="spo">Suggestions</button>
    <div class="pon-top"><h1 id="pon-h"></h1><span class="wb-mute wb-small" id="pon-sub"></span></div><ol class="pon-rail" id="pon-rail" aria-label="Where this PO goes"></ol></div>
  <div class="pon-body">${spoShell()}
  <section class="pon-main" id="pon-form" tabindex="-1" aria-labelledby="pon-h"><div id="pon-msg" role="alert"></div><div id="pon-clash"></div>
  <div class="pon-form">
  <div class="pon-col">
    <div class="pon-prod wb-field" id="pon-w-prod"><div class="wb-pic" id="pon-pic"></div><div id="pon-what"></div>${_ponErr('prod')}</div>
    <div class="pon-sell" id="pon-sell" aria-live="polite"></div>
    <div id="pon-ap"></div>
    <div class="pon-rec" id="pon-rec"></div>
  </div>
  <div class="pon-col">
    <div><div class="wb-row"><div>${_ponTabs('type','PO type',[['production','Production'],['sample','Sample']])}</div><div data-prod>${_ponTabs('reason','Reason',Object.entries(PON_REASON))}</div>
      <div class="wb-field" id="pon-w-over" data-prod>${_ponTabs('over','For overselling?',[['yes','Yes'],['no','No']],true)}${_ponErr('over')}</div></div></div>
    <div><div class="wb-field" id="pon-w-qty"><div class="pon-qtop"><div><label class="wb-lab" for="pon-total">Total quantity</label><input class="wb-in" id="pon-total" data-k="total" inputmode="numeric" autocomplete="off" placeholder="0"></div><div class="pon-sug" id="pon-sug"></div></div>
      <div class="pon-sizes" id="pon-sizes" role="group" aria-label="Quantity per size"></div><p class="wb-mute wb-small" id="pon-zn"></p>
      <div class="pon-tot"><span id="pon-left"></span><span><b id="pon-sum"></b> of <span id="pon-of"></span></span></div><div class="wb-bar"><div id="pon-bar"></div></div>${_ponErr('qty')}</div></div>
    <div class="pon-fab"><div class="wb-row"><div class="wb-field" id="pon-w-fab"><label class="wb-lab" for="pon-fab">Fabric type</label><select class="wb-in" id="pon-fab" data-k="fab"></select>${_ponErr('fab')}</div>
      <div class="wb-field" id="pon-w-col"><label class="wb-lab" for="pon-col">Fabric colour</label><input class="wb-in" id="pon-col" data-k="colour" maxlength="80" autocomplete="off">${_ponErr('col')}</div>
      <div data-sample><label class="wb-lab" for="pon-roll">Fabric or roll number</label><input class="wb-in" id="pon-roll" data-k="roll" maxlength="120" autocomplete="off" placeholder="For the sample only"></div></div>
      <div class="wb-field" id="pon-w-work" style="margin-top:11px"><span class="wb-lab" id="pon-l-work">Extra work on this PO</span><div class="wb-chk" id="pon-work" role="group" aria-labelledby="pon-l-work">${PON_WORK.map(([k,n])=>`<button type="button" class="wb-press" data-w="${k}">${n}</button>`).join('')}<button type="button" class="wb-press" data-w="none">No vendor</button></div>${_ponErr('work')}<p class="wb-mute wb-small" id="pon-wn" style="margin-top:6px"></p></div></div>
  </div>
  <div class="pon-col">
    <div>${_ponTabs('prio','Priority <span class="wb-mute" id="pon-why" style="font-weight:400"></span>',Object.entries(PON_PRIO))}</div>
    <div class="pon-more"><div class="wb-field" id="pon-w-due"><label class="wb-lab" for="pon-due">Due date (optional)</label><input class="wb-in" id="pon-due" data-k="due" type="date">${_ponErr('due')}</div><div><label class="wb-lab" for="pon-notes">Notes for the floor</label><textarea class="wb-in" id="pon-notes" data-k="notes" maxlength="2000"></textarea></div></div>
    <div id="pon-warn"></div>
    <div class="pon-act"><button type="button" class="wb-btn key wb-press wb-busy" id="pon-save" data-do="save"><span></span></button><button type="button" class="wb-btn wb-press" data-do="look">Preview sheet</button><button type="button" class="wb-btn wb-press" id="pon-clear" data-do="clear"></button>
      <p class="pon-keys wb-mute"><kbd>Enter</kbd> next box <kbd>Ctrl</kbd> <kbd>Enter</kbd> save <kbd>/</kbd> find <kbd>Esc</kbd> back</p></div>
  </div></div></section></div></div>
  <div class="wb-layer" id="pon-done"><div class="wb-modal" role="dialog" aria-modal="true" aria-labelledby="pon-dh"><svg class="wb-tick" viewBox="0 0 52 52" aria-hidden="true"><path pathLength="1" d="M26 3a23 23 0 1 1-.1 0"/><path pathLength="1" d="M15 27l8 8 15-17"/></svg><h2 id="pon-dh"></h2><div class="wb-notes" id="pon-dn" role="status"></div>
    <div class="wb-row"><button type="button" class="wb-btn key wb-press wb-busy" data-do="print" data-first><span>Print sheet</span></button><button type="button" class="wb-btn wb-press" data-do="see">See this PO</button><button type="button" class="wb-btn wb-press" data-do="close">New PO</button></div></div></div>
  <div class="wb-layer" id="pon-ask"><div class="wb-modal" role="dialog" aria-modal="true" aria-labelledby="pon-ah"><h2 id="pon-ah"></h2><p id="pon-at"></p><div class="wb-row"><button type="button" class="wb-btn key wb-press" data-do="close" data-first>Go back</button><button type="button" class="wb-btn wb-press" id="pon-ay" data-do="yes"></button></div></div></div>
  <div class="wb-layer" id="pon-view"><div class="wb-modal wide" role="dialog" aria-modal="true" aria-label="Sheet preview"><div class="wb-row" style="align-items:center"><p>Preview only. Save the PO, then print it.</p><button type="button" class="wb-btn wb-press" data-do="close" data-first style="flex:none">Close</button></div><iframe id="pon-pdf" title="Sheet preview"></iframe></div></div>
  <div class="wb-toast" id="pon-toast" role="status"></div></div>`;
}
/* After renderPage put the form there: fill it, listen on it, and load what it needs. The form can be used at once. */
function ponStart(){
  const R=document.getElementById('pon');if(!R)return;
  _ponLayer=null;if(!_ponFresh.run)_ponFresh.say='';
  const E=_ponE('form');if(!E){spoStart();return;}                               // a phone: the list only
  R.addEventListener('click',_ponClick);E.addEventListener('input',_ponInput);E.addEventListener('keydown',_ponKeys);
  const M=_ponMine();if(_ponPlace.key){_ponBegin();return;}
  M.then(()=>{if(_ponHere()&&document.getElementById('pon')===R)_ponBegin();});   // a moment: which form is this tab's
}
let _ponOwed=false;
function _ponBegin(){
  _ponDraw();
  const lib=_plibLoad();_ponDraw();spoStart();lib.then(()=>{_ponWant();_ponDraw();});
  if(_ponWant())_ponDraw();
  if(/^(pon|spo)-/.test(_ponWas.f||'')){const e=document.getElementById(_ponWas.f);if(e)e.focus({preventScroll:true});}
  if(_ponWas.lay==='pon-done'){_ponDoneDraw();_ponShow('done');}else if(_ponWas.lay==='pon-ask'&&_ponAsk)_ponAskIt(..._ponAsk);
  _ponSellPaint(ponSellLoad());
  if(!_ponOwed){_ponOwed=true;_ponSendOwed();}
}
function _ponSellPaint(p){if(_ponSellR.st!=='ok')_ponSellR={st:'load',wait:true,why:'The stock and the sales are loading. You can fill in the form now.'};_ponSell();p.then(()=>{_ponSell();_ponSug();});}
const _ponHere=()=>currentPage==='po-create'&&!!document.getElementById('pon-form');
/* A prefill (ponOpen) waits here until the library is there. true: it was put in the form. */
let _ponPre=null;
function _ponWant(){
  const w=_ponPre;if(!w||!_plibD||!(_plibD.art||_plibD.shop))return false;
  if(_plibRun&&!_plibModel().by.has(w.code))return false;                    // the list is still being read
  _ponPre=null;_ponPutS(ponBlank());_ponS.code=w.code;const F=_ponF();
  if(!F){_ponS.code='';spoFind(w.code);_ponSay(`${w.code} is not in the Product Library.`,true);_ponKeep();return true;}
  ponPick(_ponS,F).on=true;if(w.type)ponSet(_ponS,'type',w.type);
  const z=w.sizes||{};Object.assign(_ponS,{sizes:Object.fromEntries(PON_SZ.filter(k=>z[k]>0).map(k=>[k,String(Math.round(z[k]))])),total:w.qty>0?String(Math.round(w.qty)):'',from:w.from||null,sug:w.qty>0?{qty:Math.round(w.qty),date:w.from&&w.from.date||_poPktDay()}:null});
  if(PON_PRIO[w.priority])_ponS.prio=w.priority;
  _ponKeep();return true;
}
/* Open New PO filled in. prefill={code, qty, sizes:{S:10}, priority:'urgent'|'high'|'normal', from:{rank,date}, type:'sample'}. An unsaved form is replaced only after a yes. Gives false when this person or device cannot make a PO. */
function ponOpen(prefill){
  if(!poCanCreateNow()||!poFlowIsPc()){showToast(poCanCreateNow()?'Making a PO needs a computer.':'Only Afnan, Ammar and Mustafa create a PO.',true);return false;}
  const w=prefill&&prefill.code?Object.assign({},prefill,{code:String(prefill.code).trim().toUpperCase()}):null;
  if(!_ponHere())window.showPage('po-create');
  if(w)_ponMine().then(()=>{const go=()=>{_ponPre=w;if(_ponHere()){_ponWant();_ponDraw();}};if(_ponS.dirty)_ponSwap(go);else go();});
  return true;
}
/* A product was picked in the list. An unfinished PO of the same product just opens again; a PO without a product yet, or a draft whose product is changed (mode 'swap'), takes it. */
function ponTake(r,mode){
  const S=_ponS,it=r.F&&_plibModel().by.get(r.F.code),same=S.code&&r.F&&S.code===r.F.code,open=()=>{S.on=true;spoMode('');_ponKeep();_ponDraw();};
  if(it&&(mode==='swap'||S.dirty&&!S.code)){S.on=true;_ponChoose(it);spoMode('');_ponDraw();}
  else if(same&&!mode&&S.dirty&&(!S.edit||S.on))open();
  else ponOpen(mode==='sample'?{code:r.F?r.F.code:r.code,type:'sample'}:powPrefill(r,_ponSellR.plan&&_ponSellR.plan.today));
}
function _ponSwap(go){   // showPage draws the page a moment later: wait for it
  const f=n=>{if(_ponHere())_ponAskIt('Replace the PO you started?','What you typed in New PO is not saved yet. Opening this one will remove it.','Replace it',go);else if(n)setTimeout(()=>f(n-1),50);};f(40);
}
/* Open a draft of this form to change it. */
async function ponEdit(key){
  if(!poCanCreateNow()||!poFlowIsPc()){showToast(poCanCreateNow()?'Changing a PO needs a computer.':'Only Afnan, Ammar and Mustafa change a PO.',true);return;}
  await _ponMine();
  let po=allPOs.find(p=>(p.fbKey||p.id)===key);
  try{const now=await _ponLive(key);if(now){po=now;_ponHold(po);}}catch(e){}   // the newest version; the save checks it again
  if(!ponDraft(po)){showToast(po&&po.poStatus==='cancelled'?'This PO is cancelled.':PON_STARTED,true);return;}
  const S=_ponS,show=()=>{if(_ponHere())_ponDraw();},go=()=>{_ponPre=null;_ponPutS(ponFromPO(po)).on=true;_ponKeep();show();};
  if(S.dirty&&S.edit===key){                                                 // the same draft, half changed already: it is never replaced without asking
    if(S.ver!==po.sheetVersion&&po.editTry!==S.tryId)S.clash=ponClash(po);
    S.on=true;_ponKeep();window.showPage('po-create');show();return;
  }
  if(!S.dirty)go();
  window.showPage('po-create');
  if(S.dirty)_ponSwap(go);
}
function _ponClashDraw(F){   // somebody saved the draft first: both versions, side by side, and a choice
  const S=_ponS,C=S.clash,E=_ponEsc;if(!C){_ponPut('clash','');return;}
  const p=C.po,on=PON_SZ.filter(z=>_ponNum(S.sizes[z])||_ponNum(p.sizes[z])),row=(n,z,t)=>`<tr><th scope="row">${E(n)}</th>${on.map(k=>`<td${_ponNum(S.sizes[k])!==_ponNum(p.sizes[k])?' class="out"':''}>${_ponNum(z[k])}</td>`).join('')}<td${_ponNum(S.total)!==_ponNum(p.qty)?' class="out"':''}>${t}</td></tr>`;
  const more=F?ponChanges(p,ponFields(S,F,{})).filter(t=>!/^(quantity|XS|S|M|L|XL|2XL) \d/.test(t)):[];
  _ponPut('clash',`<div class="wb-note pon-clash" role="group" aria-labelledby="pon-ch"><p id="pon-ch"><b>${E(C.by)} saved version ${C.ver} of ${E(p.id)} while you were changing it.</b> What you typed is not saved. It is still here.</p>
    <table class="pon-zt"><thead><tr><th scope="col">Pieces</th>${on.map(z=>`<th scope="col">${z}</th>`).join('')}<th scope="col">Total</th></tr></thead><tbody>${row('You typed',S.sizes,_ponNum(S.total))}${row('Version '+C.ver,p.sizes,_ponNum(p.qty))}</tbody></table>
    ${more.length?`<p class="wb-small">From version ${C.ver} to yours: ${E(more.join(', '))}.</p>`:''}<div class="wb-row"><button type="button" class="wb-btn wb-press" id="pon-theirs" data-do="theirs">Use version ${C.ver}</button><button type="button" class="wb-btn wb-press" id="pon-mine" data-do="mine">Keep what I typed</button></div></div>`);
}

function _ponPut(k,h){const e=_ponE(k),f=e&&e.contains(document.activeElement)&&document.activeElement.id;if(!e||e._h===h)return;e._h=h;e.innerHTML=h;const b=f&&document.getElementById(f);if(b)b.focus({preventScroll:true});}
/* The one screen has two looks: the list, and the form with the list beside it (S.on). Called by every drawing; what it gives runs when the form is filled. The focus is where the work
   goes on at once, the movement is only drawn over it. */
function _ponTurn(){
  const S=_ponS,R=document.getElementById('pon'),view=S.on?'form':'list',code=S.on?S.code:'',was=R.dataset.view,old=R.dataset.code;
  _ponPut('rest',!S.on&&S.dirty?`<p class="wb-note pon-rest"><b>${_ponEsc(ponRest(S))}</b> <span><button type="button" class="wb-btn wb-press" id="pon-cont" data-do="cont">Continue</button><button type="button" class="wb-btn wb-press" id="pon-drop" data-do="clear">Clear</button></span></p>`:'');
  if(was===view&&old===code)return null;
  const li=_spo.from,pic=S.on&&li&&li.isConnected&&li.querySelector('img'),at=pic&&pic.getBoundingClientRect();_spo.from=null;
  R.dataset.view=view;R.dataset.code=code;_ponOut(false);_spo.mode='';spoSide(S.on,code||old);
  if(!was)return null;
  _ponMsg('');_ponCalm();_ponE('toast').classList.remove('is-open');if(S.on){window.scrollTo(0,0);_ponE('form').focus({preventScroll:true});}
  return()=>{
    if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;
    const ease='cubic-bezier(.22,1,.36,1)',go=(e,from,ms)=>e.animate([from,{}],{duration:ms,easing:ease}),list=document.getElementById('spo');
    if(!S.on){go(list,{opacity:0,transform:'translateY(10px)'},300);return;}
    if(was===view)go(R.querySelector('.pon-form'),{opacity:.3},250);
    else{go(R.querySelector('.pon-form'),{opacity:0,transform:'translateX(24px)'},360);if(getComputedStyle(list).visibility==='visible')go(list,{opacity:0,transform:'translateX(-16px)'},320);}
    const to=_ponE('pic').getBoundingClientRect(),fly=at&&_ponE('pic').querySelector('img')&&pic.cloneNode();if(!fly)return;   // the picture goes from its row into the form
    fly.className='pon-fly';Object.assign(fly.style,{left:to.left+'px',top:to.top+'px',width:to.width+'px',height:to.height+'px'});R.append(fly);
    fly.animate([{transform:`translate(${at.left-to.left}px,${at.top-to.top}px) scale(${at.width/to.width},${at.height/to.height})`},{transform:'none',offset:.85},{transform:'none',opacity:0}],{duration:420,easing:ease}).finished.catch(()=>{}).then(()=>fly.remove());
  };
}
/* The list where there is no room beside the form: it slides over it. */
function _ponOut(on){const R=document.getElementById('pon');R.classList.toggle('is-out',on);_ponE('sugs').setAttribute('aria-expanded',on);}
function _ponFind(){if(getComputedStyle(document.getElementById('spo')).visibility==='hidden')_ponOut(true);const q=_spoE('q');q.focus({preventScroll:true});q.select();}
function _ponDraw(){
  if(!_ponHere())return;
  const end=_ponTurn(),S=_ponS,F=_ponF(),smp=S.type==='sample',lock=ponLocked(S),R=document.getElementById('pon');
  _ponE('h').textContent=S.edit?'Change '+S.edit:'New production order';
  _ponE('sub').textContent=S.edit?`Version ${S.ver} now`:S.from&&S.from.rank?`From suggestion #${S.from.rank}`:'Gets its number when saved';
  _ponE('save').firstElementChild.textContent=S.edit?'Save changes':'Create draft';_ponE('clear').textContent=S.edit?'Leave it as it was':'Clear';
  _ponPut('rail',PON_NEXT.map(([n,...need],i)=>{const off=need.length&&!need.some(k=>S.work[k]);return`<li${i?'':' aria-current="step"'} class="${off?'off':''}">${n}${off?'<small>not needed</small>':''}</li>`;}).join(''));
  R.querySelectorAll('[data-prod]').forEach(e=>{e.hidden=smp;});R.querySelectorAll('[data-sample]').forEach(e=>{e.hidden=!smp;});
  [['type',S.type],['reason',S.reason],['over',S.over],['prio',S.prio]].forEach(([k,v])=>{
    const b=_ponE(k),l=[...b.querySelectorAll('button')],i=l.findIndex(x=>x.dataset.v===v),p=b.firstElementChild;b.dataset.v=k==='prio'?v:'';p.hidden=i<0;p.style.translate=Math.max(i,0)*100+'%';
    l.forEach((x,j)=>{x.setAttribute('aria-checked',i===j);x.tabIndex=j===Math.max(i,0)?0:-1;x.disabled=k==='prio'&&lock&&x.dataset.v!=='urgent';});
  });
  _ponE('why').textContent=smp?'Samples are always Urgent':lock?'Always Urgent for overselling':'';
  R.querySelectorAll('[data-w]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.w==='none'?S.none:S.work[b.dataset.w]===true));
  _ponE('wn').textContent=!F||_ponOwn()?'':F.workFrom==='library'?'Filled in from the Product Library.':F.workFrom?`Filled in from ${F.workFrom}. Check it.`:'Not known for this product. Tick what it needs, or "No vendor".';
  const D=_plibD||{P:{}},fabs=[...new Set([...(F?F.fabs:[]),S.fab,...(D.art?_plibModel().fabs:[])])].filter(Boolean);
  _ponPut('fab','<option value="">Choose</option>'+fabs.map(f=>`<option value="${_ponEsc(f)}">${_ponEsc(f)}</option>`).join(''));
  const v=_ponSizes(F);_ponE('zn').textContent=v;
  R.querySelectorAll('[data-k]').forEach(e=>{const x=S[e.dataset.k]||'';if(e.value!==x)e.value=x;});
  R.querySelectorAll('[data-z]').forEach(e=>{const x=S.sizes[e.dataset.z]||'';if(e.value!==x)e.value=x;});
  const img=F&&_plibImg(F.imgs[0],400),err=D.P.art&&D.P.art.err&&!D.art;
  _ponPut('pic',img?`<img src="${_ponEsc(img)}" alt="">`:`<span class="wb-mute">${F?'No picture':'Picture'}</span>`);
  _ponPut('what',F?`<b>${_ponEsc(F.name)}</b>${_ponEsc(F.code)}<br>${F.approved?'<span class="wb-mute">Approved</span>':'<span class="wb-tag">To approve</span>'}${_ponOwn()&&D.art&&!_ponIt()?'<br><span class="wb-mute">Not in the Product Library any more. The PO keeps its own details.</span>':''}${S.edit?'<br><button type="button" class="wb-link" id="pon-swap" data-do="swap">Change the product</button>':''}`:err?'<p class="wb-err">The products could not be loaded.</p><button type="button" class="wb-link" data-do="lib">Try again</button>':!D.art?'<p class="wb-mute">Loading the Product Library.</p>':'<p class="wb-mute">Pick a product from the suggestions, or search. Its picture, fabric and sizes come from the Product Library.</p>');
  _ponApprove(F);_ponRecipe(F);_ponSell();_ponSug();
  _ponPut('warn',[...ponWarn(F),..._ponKeepBad?[['This device cannot keep what you type. Save before you leave the page.']]:[]].map(([t,id,go])=>`<p class="wb-note warn" style="margin-bottom:6px">${_ponEsc(t)}${id?` <button type="button" class="wb-link" data-po="${_ponEsc(id)}">See it</button>`:go?` <button type="button" class="wb-link" id="pon-pos" data-do="${go}">Try again</button>`:''}</p>`).join('')
    +(F&&F.oldies.length?`<p class="wb-mute wb-small">Old style PO still moving: ${F.oldies.map(p=>_ponEsc(p.id)).join(', ')}. Not counted.</p>`:''));
  _ponLight();if(end)end();
}
function _ponSizes(F){   // the table; a new one only when the sizes, the chart or the last PO differ
  const S=_ponS,on=PON_SZ.filter(z=>!F||F.sizes.on.includes(z)||_ponNum(S.sizes[z])),L=F&&F.last,E=_ponEsc,rows=F&&F.chart?F.chart.rows.slice(0,8):[],row=(h,f)=>`<span class="rh">${E(h)}</span>`+on.map(z=>`<span>${E(f(z))}</span>`).join('');
  _ponE('sizes').style.setProperty('--zn',on.length);_ponE('sizes').hidden=!on.length;
  _ponPut('sizes','<span class="rh h1">Size</span>'+on.map(z=>`<label class="h1" for="pon-z-${z}">${z}</label>`).join('')+'<span class="rh">Quantity</span>'+on.map(z=>`<input id="pon-z-${z}" data-z="${z}" inputmode="numeric" autocomplete="off" placeholder="0">`).join('')
    +(F?row('Last PO',z=>L?String(_ponNum(L.sizes&&L.sizes[z])):'–')+rows.map(r=>row(r.m,z=>r.v&&r.v[z]||'–')).join(''):''));
  if(!F)return'';
  return[F.sizes.other.length?`It also comes in ${F.sizes.other.join(', ')}. The cutting screen takes XS to 2XL only, so not on this PO.`:'',!F.sizes.known?'The library has no sizes for this product, so all six are shown.':'',!F.chart?'No size chart.':!rows.length?'The size chart is a picture. It is printed on the sheet.':F.chart.rows.length>8?'More measures are in the library.':''].filter(Boolean).join(' ');
}
const _PON_PLACES=['prod','qty','over','fab','col','work','due'];            // the places that can be wrong
function _ponLight(){   // runs on every key
  const S=_ponS,F=_ponF(),t=_ponNum(S.total),s=_ponSum(S.sizes),no=ponCheck(S,F,_poPktDay()),bad=no.map(x=>x[0]);
  _ponE('sum').textContent=s;_ponE('of').textContent=t;_ponE('left').textContent=ponLeft(S);_ponE('bar').style.setProperty('--v',t?Math.min(1,s/t):0);
  _ponClashDraw(F);
  _PON_PLACES.forEach(k=>{const w=_ponE('w-'+k);if(!w.classList.contains('is-error'))return;if(!bad.includes(k)){w.classList.remove('is-error','wb-shake');_ponE('e-'+k).textContent='';}else _ponE('e-'+k).textContent=no.find(x=>x[0]===k)[1];});
}
function _ponApprove(F){   // a product nobody approved yet: what is known, and the library's own approval
  if(!F||F.approved||F.retired){_ponPut('ap','');return;}
  const it=_ponIt(),v=_plibView(it),need=_plibNeed(it,v),busy=_plibBusy.has(it.id),why=it.two?'Two names use this code. Look at it in the library first.':_plibDrafts()[it.id]?'It has changes in the library that are not saved. Open it there first.':need.length?'Still needed: '+need.join(', ')+'.':'',E=_ponEsc;
  _ponPut('ap',`<div class="pon-ap"><h2>Check it, then approve</h2><dl class="wb-dl"><dt>Name</dt><dd>${E(v.name)}</dd><dt>Colour</dt><dd>${E(v.colour||'Not known')}</dd><dt>Fabric type</dt><dd>${E(v.fabricTypes.join(', ')||'Not known')}</dd><dt>Extra work</dt><dd>${E(v.work?_plibWorkText(v.work):'Not known')}</dd><dt>Sizes</dt><dd>${E(it.made.join(' ')||'Not known')}</dd></dl>
    ${why?`<p class="wb-note warn">${E(why)}</p>`:''}<div class="wb-row">${why?'':`<button type="button" class="wb-btn key wb-press wb-busy" id="pon-ok" data-do="approve"${busy?' aria-disabled="true"':''}><span>Approve and continue</span></button>`}<a class="wb-btn wb-press" href="${E(_plibHref('p',it.id))}">Open in the library</a></div></div>`);
}
function _ponRecipe(F){
  const r=F&&ponRecipe(F.last),E=_ponEsc;
  _ponPut('rec',`<h2>Recipe book</h2>`+(r?`<p>${E(r.id)}, ${r.qty} pieces${r.days?`, ${r.days} ${r.days===1?'day':'days'} from start to QC`:''}<br>${E(PON_SZ.filter(z=>_ponNum(r.sizes[z])).map(z=>z+' '+r.sizes[z]).join(', ')||'No sizes on it')}<br>${E(r.fab)}${r.work?', '+E(r.work):''}${r.slow?`<br>Slowest: ${E(r.slow[0])}, ${r.slow[1]} days`:''}${r.done&&r.days?'':'<br><span class="wb-mute">Real days show here once a PO finishes.</span>'}</p><button type="button" class="wb-link" data-do="last">Use last settings</button>`
    :`<p class="wb-mute">${!F?'Pick a product to see its last PO.':F.first===null?'The PO list did not load.':'First PO for this product. It starts learning from here.'}</p>`));
}
function _ponSell(){
  if(!_ponHere())return;
  const e=_ponE('sell'),S=_ponS,E=_ponEsc,F=_ponF();
  if(!F||S.type==='sample'){e.className='pon-sell';_ponPut('sell',F?'<h2>Selling</h2><p class="wb-mute">A sample is not counted against sales.</p>':'<p class="wb-mute">Pick a product to see how it is selling.</p>');return;}
  const v=_ponSellNow(F.code,F);e.className='pon-sell '+v.cls;
  _ponPut('sell',`<h2><i class="wb-dot ${v.cls}"></i><span>${E(v.head)}</span></h2>${v.say.map(t=>`<p>${E(t)}</p>`).join('')}${v.again?'<button type="button" class="wb-link" data-do="sell">Try again</button>':''}${v.link?`<a class="wb-link" href="${E(_plibHref('p',F.code))}">Open in the library</a>`:''}`
    +(v.dl?`<dl class="wb-dl">${v.dl.map(([a,b])=>`<dt>${a}</dt><dd>${E(b)}</dd>`).join('')}</dl><table class="pon-zt"><thead><tr><th scope="col">Size</th>${v.rows.map(r=>`<th scope="col">${E(r[0])}</th>`).join('')}</tr></thead><tbody><tr><th scope="row">Stock</th>${v.rows.map(r=>`<td${Number(r[1])<=0?' class="out"':''}>${E(r[1])}</td>`).join('')}</tr><tr><th scope="row">Days left</th>${v.rows.map(r=>`<td${r[2]==='Out'?' class="out"':''}>${E(r[2])}</td>`).join('')}</tr></tbody></table>
    ${ponFreshHtml(Date.now(),'pon-fresh')}`:''));
}
function _ponSug(){
  if(!_ponHere())return;
  const S=_ponS,F=_ponF(),v=F&&_ponSellNow(F.code),mute=t=>`<span class="wb-mute">${t}</span>`,cap=ponCapped(S,F);
  _ponPut('sug',S.type==='sample'?mute('Samples have no suggested quantity'):!F?mute('Pick a product for a suggestion'):cap?'<span>Test run</span>'+PON_TEST.map(n=>`<button type="button" class="wb-press" data-n="${n}">${n}</button>`).join('')+mute(`${PON_CAP} at most ${S.reason==='new_drop'?'on a new drop':F.first?'on a first PO':'until the PO list is here'}`)
    :v&&v.use?`<button type="button" class="wb-press" data-do="use">Use these ${v.use.qty}</button>${mute(`Suggested today, by size.${v.use.small?` Fewer than ${STK.minPO}: small for a PO.`:''}`)}`:mute(v&&v.dl?v.make>0?'No suggestion for this product':'Enough for now, nothing to add':_ponSellR.wait?'The suggestion is loading':'No suggestion'));
}

/* ── movement, dialogs ── */
const _ponReplay=(e,c)=>{e.classList.remove(c);void e.offsetWidth;e.classList.add(c);};
function _ponSay(t,bad){const e=_ponE('toast');if(!e){showToast(t,!!bad);return;}e.textContent=t;e.classList.add('is-open');clearTimeout(_ponToastT);_ponToastT=setTimeout(()=>e.classList.remove('is-open'),3500);}
function _ponMsg(t,more){_ponPut('msg',t?`<p class="wb-note bad">${_ponEsc(t)}${more||''}</p>`:'');if(t)_ponE('msg').scrollIntoView({block:'nearest'});}
function _ponShow(k){   // the focus goes in, stays in, and comes back
  const e=_ponE(k);if(!e)return;_ponHide();_ponBack=document.activeElement;_ponLayer=e;
  [...e.parentNode.children].forEach(x=>{if(x!==e&&!x.classList.contains('wb-toast'))x.inert=true;});
  e.classList.add('is-open');(e.querySelector('[data-first]')||e.querySelector('button')).focus({preventScroll:true});
}
function _ponHide(){
  const e=_ponLayer;if(!e)return;_ponLayer=null;[...e.parentNode.children].forEach(x=>{x.inert=false;});e.classList.remove('is-open');
  if(_ponPdf){URL.revokeObjectURL(_ponPdf);_ponPdf='';_ponE('pdf').removeAttribute('src');}
  const b=_ponBack&&(_ponBack.isConnected?_ponBack:document.getElementById(_ponBack.id));if(b)b.focus({preventScroll:true});
}
function _ponAskIt(h,t,yes,go){_ponE('ah').textContent=h;_ponE('at').textContent=t;_ponE('ay').textContent=yes;_ponAsk=[h,t,yes,go];_ponShow('ask');}
async function _ponWait(btn,work){btn.setAttribute('aria-disabled','true');const t=setTimeout(()=>btn.setAttribute('aria-busy','true'),300);try{return await work;}finally{clearTimeout(t);btn.removeAttribute('aria-busy');btn.removeAttribute('aria-disabled');}}

/* ── typing and pressing ── */
function _ponInput(e){
  const t=e.target,d=t.dataset,S=_ponS;if(!d.k&&!d.z)return;
  if(d.z||d.k==='total'){const x=t.value.replace(/\D/g,'').slice(0,5);if(x!==t.value)t.value=x;}
  if(d.z)S.sizes[d.z]=t.value;else S[d.k]=t.value;
  S.dirty=true;
  _ponLight();_ponKeep();
}
function _ponChoose(it){
  const S=_ponS;S.code=it.code;ponPick(S,_ponF());S.dirty=true;_ponMsg('');_ponKeep();_ponDraw();
}
function _ponFill(o,say){Object.assign(_ponS,o,{dirty:true});_ponKeep();_ponDraw();_ponReplay(_ponE('sum'),'wb-num');if(say)_ponSay(say);}
function _ponClick(e){
  const at=k=>e.composedPath().some(x=>x.id===k);                            // the path of the press: the button may have been drawn again since
  if(at('spo')&&!at('pon-rest'))return;                                       // the list has its own (js/po-suggest.js)
  if(at('pon-form'))_ponOut(false);
  const b=e.target.closest('button');if(!b||b.disabled)return;
  const d=b.dataset,S=_ponS,F=_ponF(),box=b.closest('[data-tabs]');
  if(box){ponSet(S,box.dataset.tabs,d.v);S.dirty=true;_ponKeep();_ponDraw();return;}
  if(d.w){if(d.w==='none'){S.none=!S.none;if(S.none)S.work={};}else{S.work[d.w]=!S.work[d.w];if(S.work[d.w])S.none=false;}S.dirty=true;_ponKeep();_ponDraw();return;}
  if(d.n){const n=Number(d.n),v=_ponSellNow(S.code),L=F&&F.last,on=F.sizes.on,w=on.map(z=>_ponNum(L&&L.sizes&&L.sizes[z])),sh=_stkShare(n,w.some(Boolean)?w:on.map(()=>1));_ponFill({total:d.n,sizes:Object.fromEntries(on.map((z,i)=>[z,sh[i]?String(sh[i]):'']))},v&&!w.some(Boolean)?'Shared out evenly. Change the sizes as you need.':'Shared out as on '+(L&&L.id)+'.');return;}
  if(d.po){window.openPODetail(d.po);return;}
  const go=_PON_DO[d.do];if(go&&b.getAttribute('aria-disabled')!=='true')go(b,S,F);
}
const _PON_DO={
  save:()=>_ponSave(),
  close:()=>_ponHide(),
  yes:()=>{const f=_ponAsk;_ponAsk=null;_ponHide();if(f)f[3]();},
  back:()=>{_ponShut();_ponDraw();},
  cont:(b,S)=>{S.on=true;_ponKeep();_ponDraw();},
  sugs:()=>{if(document.getElementById('pon').classList.contains('is-out'))_ponOut(false);else _ponFind();},
  swap:()=>{_ponFind();spoMode('swap');},
  clear:(b,S)=>{const go=()=>{_ponWipe();_ponDraw();};if(S.edit){const k=S.edit,off=()=>{const on=S.on;go();if(on)window.openPODetail(k);};if(S.dirty)_ponAskIt('Leave '+k+' as it was?','What you changed is not saved. It will be removed.','Leave it',off);else off();}else _ponAskIt('Clear this PO?','Everything typed here will be removed.','Clear',go);},
  lib:()=>{_plibLoad('failed').then(_ponDraw);_ponDraw();},
  theirs:(b,S)=>{const p=S.clash.po;_ponPutS(ponFromPO(p)).on=true;_ponKeep();_ponMsg('');_ponDraw();_ponCalm();},
  mine:(b,S)=>{const n=ponFromPO(S.clash.po);Object.assign(S,{ver:n.ver,editCode:n.editCode,own:n.own,clash:null,dirty:true});_ponKeep();_ponMsg('');_ponDraw();_ponE('save').focus({preventScroll:true});_ponSay('Your numbers stay. Press Save changes to put them on the PO.');},
  another:(b,S)=>{Object.assign(S,{tryId:_ponNew(),tried:[],before:null,made:false});_ponKeep();_ponMsg('');_ponE('save').focus({preventScroll:true});_ponSay('This form makes a new PO now. Press Create draft.');},
  pos:async b=>{if(_posLoadAt===null){_ponSay('The PO list is still loading.');return;}await _ponWait(b,_ponPosAll());_ponDraw();if(_plibPosOk())_ponSellPaint(ponSellLoad());else _ponSay('The PO list did not load. Check your connection.',true);},
  sell:()=>_ponSellPaint(ponSellAgain()),
  fresh:()=>{ponRefresh();},
  use:(b,S,F)=>{const u=_ponSellNow(S.code).use,on=F.sizes.on,z=Object.fromEntries(on.filter(k=>u.sizes[k]).map(k=>[k,String(u.sizes[k])])),n=_ponSum(z);_ponFill({sizes:z,total:String(n||u.qty),sug:{qty:u.qty,date:u.date}},n&&n<u.qty?`${u.qty-n} of the ${u.qty} are for sizes that are not on this PO.`:'');},
  last:(b,S,F)=>{const L=F.last,j=L.jobCopies,on=F.sizes.on,z=Object.fromEntries(on.filter(k=>_ponNum(L.sizes&&L.sizes[k])).map(k=>[k,String(L.sizes[k])])),w=F.workFrom===L.id||!j?S.work:{...j.printing?{printing:true}:{},...j.embroidery?{embroidery:true}:{},...j.washing?{dye:true}:{}};
    _ponFill({sizes:z,total:String(_ponSum(z)||''),fab:L.fabric||S.fab,colour:L.colour||S.colour,work:w,none:!Object.keys(w).length&&!!(j||S.none)},'Filled from '+L.id+'.');},
  approve:async b=>{const code=_ponS.code,r=await _ponWait(b,plibSave(code,true));if(_ponS.code!==code)return;
    if(r.ok){const F=_ponF(),S=_ponS;if(!S.fab)S.fab=F.fab;if(!S.colour)S.colour=F.colour;if(!S.none&&!Object.keys(S.work).some(k=>S.work[k])&&F.work){ponPick(S,Object.assign({},F,{fab:S.fab,colour:S.colour}));}_ponKeep();_ponDraw();_ponSay('Approved. It is saved on the product.');}
    else{_ponDraw();_ponMsg(r.clash?'Someone changed this product meanwhile. Look at it in the Product Library.':r.err);}},
  look:async(b,S,F)=>{if(!F){_ponSay('Pick a product first.',true);return;}
    try{const po=Object.assign(ponFields(S,F,{}),{id:S.edit||'Not saved',sheetVersion:S.edit?S.ver+1:1}),see=navigator.pdfViewerEnabled!==false,r=await _ponWait(b,window.printDocument({type:'po-draft',filename:'Preview.pdf',data:ponSheet(po,{now:Date.now(),state:'NOT SAVED'}),...see?{deliver:'blob'}:{}}));if(r===false)return;if(!see){_ponSay('This browser cannot show a PDF, so the preview was downloaded.');return;}_ponShow('view');_ponPdf=URL.createObjectURL(r.blob);_ponE('pdf').src=_ponPdf;}
    catch(e){_ponSay('The preview could not be made. '+(e&&e.message||''),true);}},
  print:b=>_ponWait(b,ponPrint(_ponDone.id)).then(ok=>{if(ok&&_ponDone)_ponDone.again=false;_ponDoneDraw();}),
  see:()=>{const id=_ponDone.id;_ponHide();window.openPODetail(id);},
  tell:()=>_ponTellNow()
};
function _ponKeys(e){
  const t=e.target;
  const box=t.closest('[data-tabs]'),step={ArrowRight:1,ArrowLeft:-1}[e.key];
  if(box&&step){e.preventDefault();const l=[...box.querySelectorAll('button')].filter(x=>!x.disabled),n=l[(l.indexOf(t)+step+l.length)%l.length];n.click();n.focus();return;}
  if(e.key==='Enter'&&t.tagName==='INPUT'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();const l=[..._ponE('form').querySelectorAll('input,select,textarea')].filter(x=>x.offsetParent);const n=l[l.indexOf(t)+1];if(n)n.focus();}
}
document.addEventListener('keydown',e=>{   // one listener for the whole visit; it does nothing on another page
  if(typeof currentPage==='undefined'||currentPage!=='po-create'||!_ponHere())return;
  if(_ponLayer){if(e.key==='Escape')_ponHide();return;}
  const t=e.target,tag=t.tagName||'';
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){if(_ponS.on){e.preventDefault();_ponSave();}}
  else if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(tag)){e.preventDefault();_ponFind();}
  else if(e.key==='Escape'&&tag!=='SELECT'&&t.type!=='date'){               // one step back: the search, the pick, the list over the form, the form. A drop-down and a calendar close themselves
    if(t.id==='spo-q'&&_spo.q){e.preventDefault();spoFind('');}
    else if(_spo.mode)spoMode('');
    else if(document.getElementById('pon').classList.contains('is-out')){_ponOut(false);_ponE('sugs').focus({preventScroll:true});}
    else if(_ponS.on)_PON_DO.back();
    else if(_spo.q)spoFind('');
  }
});
function _ponCalm(){_PON_PLACES.forEach(k=>{_ponE('w-'+k).classList.remove('is-error','wb-shake');_ponE('e-'+k).textContent='';});}
/* Look for a PO that somebody else made of this product meanwhile, then save. */
async function _ponTry(S,F){
  if(!S.edit||S.code!==S.editCode){
    let l;try{l=await _ponPosOf(F.code);}catch(e){console.warn('[new po] other POs:',e&&e.message);return{ok:false,error:'It could not be checked if somebody else made a PO for this product. Nothing was saved. Check your connection and press the button again.'};}
    const u=ponUnseen(l,S,F),by=p=>p.createdBy===session.name?'you':p.createdBy||'someone';l.forEach(p=>{if(ponDraft(p)||u.includes(p))_ponHold(p);});
    if(u.length)return{ids:u.map(p=>p.id),ask:[`${u[0].id} was made for this product by ${by(u[0])}. Make another?`,`It has ${_ponNum(u[0].qty)} pieces and is ${_ponWord(u[0])}.${u.length>1?' There is also '+u.slice(1).map(p=>`${p.id} by ${by(p)}`).join(', ')+'.':''}`,'Make another']};
  }
  return S.edit?ponSaveEdit(S,F):ponCreate(S,F);
}
/* The button. The form stays as it was typed until the save is confirmed. */
async function _ponSave(){
  if(_ponBusy||!_ponHere())return;
  const S=_ponS,F=_ponF(),bad=ponCheck(S,F,_poPktDay());_ponMsg('');
  if(bad.length){
    bad.forEach(([k,m])=>{const w=_ponE('w-'+k);w.classList.add('is-error');_ponReplay(w,'wb-shake');_ponE('e-'+k).textContent=m;});
    _ponE('total').classList.toggle('okv',_ponNum(S.total)>0);
    const f=bad[0][2],el=f==='size'?_ponE('z-'+(F?F.sizes.on:PON_SZ).find((z,i,l)=>!_ponNum(S.sizes[z])||i===l.length-1)):f==='over'||f==='work'?_ponE(f).querySelector('button'):f==='prod'?_ponE('ok')||_ponE('form'):_ponE(f);
    if(el)el.focus({preventScroll:true});_ponE('e-'+bad[0][0]).scrollIntoView({block:'nearest'});return;
  }
  if(_ponOff()){_ponMsg('No connection. Nothing was saved. Your form is kept: press the button again when you are online.');return;}
  _ponBusy=S.dirty=true;let r;
  try{r=await _ponWait(_ponE('save'),_ponTry(S,F));}
  catch(e){console.warn('[new po]',e);r={ok:false,error:'It could not be saved. Your form is kept. '+(e&&e.message||'')};}
  finally{_ponBusy=false;}
  if(r.ask){if(_ponS===S&&_ponHere()){_ponDraw();_ponAskIt(...r.ask,()=>{S.okay=[...S.okay,...r.ids];_ponKeep();_ponSave();});}return;}
  if(!r.ok){
    if(_ponS!==S||!_ponHere()){showToast(r.error,true);if(_ponS!==S)return;}
    if(r.code==='half'){const n=ponFromPO(Object.assign({fbKey:r.id},r.po));Object.assign(S,{made:true,edit:r.id,ver:n.ver,editCode:n.editCode,own:n.own});}
    if(r.code==='other')S.clash=ponClash(r.po);
    if(r.code==='moved'&&r.po.poStatus!=='cancelled'&&!S.made){S.made=true;S.owe.push(_ponOwe(r.po,F,null,['Raees','Mustafa']));_ponSendOwed();}   // the first try told nobody
    if(r.code==='moved')_ponHold(Object.assign({},r.po,{fbKey:r.id}));
    _ponKeep();if(!_ponHere())return;
    _ponDraw();_ponMsg(r.error,r.code==='moved'?` <button type="button" class="wb-link" data-po="${_ponEsc(r.id)}">See ${_ponEsc(r.id)}</button> <button type="button" class="wb-link" data-do="another">Make a new PO from this form</button>`:'');return;
  }
  const ed=S.edit&&!S.made?r:null,po=r.po;if(_ponS===S){_spo.gone=!ed;_ponWipe();}
  try{logActivity(ed?'PO edited':'PO created',`${po.id} — ${ed?ed.list.join(', ')||'no change':po.name+' ('+po.qty+' pcs) — draft'}`);
    const m=po.embellishment;if(m.required&&m.recipeStatus!=='locked')logActivity(m.recipeStatus==='missing'?'Recipe Missing':'Recipe Needs Lock',`${po.id} — ${po.code}: ${m.recipeStatus==='missing'?'Recipe required before PP approval.':'Recipe exists but not locked by Ammar.'}`);}catch(e){}
  _ponDone={id:po.id,po,ed,again:!!ed&&ed.printed&&ed.list.length>0,left:ponTell(po,F,ed),fail:[],busy:false};
  if(_ponDone.left.length){_ponS.owe.push(_ponDone.owe=_ponOwe(po,F,ed,_ponDone.left.map(j=>j[0])));_ponKeep();}   // kept until each one is told, also when the tab is closed now
  if(_ponHere()){_ponDraw();spoLoad();_ponDoneDraw();_ponShow('done');}else showToast(po.id+(ed?' is changed.':' is saved as a draft.'));
  _ponTellNow();
}
async function _ponTellNow(){   // the notices, after the PO is safe. What fails is said and can be tried again
  const D=_ponDone;if(!D||D.busy)return;
  D.busy=true;D.fail=[];_ponDoneDraw();
  const res=await Promise.all(D.left.map(async j=>{try{if(_ponOff())throw new Error('no connection');await j[2]();return null;}catch(e){console.warn('[new po] notice:',e&&e.message);return j;}}));
  D.busy=false;D.sent=(D.sent||[]).concat(D.left.filter(j=>!res.includes(j)).map(j=>j[0]));D.left=D.fail=res.filter(Boolean);
  if(D.owe)_ponOweDone(D.owe,D.left.map(j=>j[0]));
  _ponDoneDraw();
  if(D.fail.length&&!(_ponHere()&&_ponLayer))showToast(`${D.id} is saved, but ${D.fail.map(j=>j[1]).join(' and ')} could not be told.`,true);
}
/* The notices of a saved PO that did not go out: kept with the form, sent when this browser opens New PO again. */
const _ponOwe=(po,F,ed,left)=>({po:ponSlim(po),was:ed?ed.was:null,list:ed?ed.list:[],printed:!!ed&&!!ed.printed,trims:F.trims,left});
function _ponOweDone(o,left){o.left=left;const L=_ponS.owe,i=L.indexOf(o);if(!left.length&&i>=0)L.splice(i,1);_ponTidy();}
async function _ponSendOwed(){
  for(const o of _ponS.owe.filter(x=>!_ponDone||_ponDone.owe!==x)){
    let left=o.left;
    try{
      if(_ponOff())return;
      const p=await _ponLive(o.po.id);
      if(!p||p.poStatus==='cancelled'||p.sheetVersion!==o.po.sheetVersion)left=[];      // changed again since: the later change told them
      else for(const j of ponTell(p,{trims:o.trims},o.was?{was:o.was,list:o.list,printed:o.printed}:null))if(left.includes(j[0])){await j[2]();left=left.filter(x=>x!==j[0]);}
      left=[];
    }catch(e){console.warn('[new po] owed notice:',e&&e.message);}
    _ponOweDone(o,left);
  }
}
function _ponDoneDraw(){
  const D=_ponDone;if(!D||!_ponHere())return;
  const n=[D.ed?'':'Kashif can start cutting from it.'],sent=D.sent||[];
  _ponE('dh').textContent=D.ed?`${D.id} is now version ${D.po.sheetVersion}`:`${D.id} saved as draft`;
  if(sent.includes('Raees'))n.push(D.ed?'Raees is told what changed.':'Raees is told.');if(sent.includes('Mustafa'))n.push('Mustafa is told about TU.');if(sent.includes('Kashif'))n.push('Kashif is told to use the new sheet.');if(D.busy&&D.left.length)n.push('Telling the others.');
  _ponPut('dn',(n.filter(Boolean).length?`<p>${n.filter(Boolean).map(_ponEsc).join(' ')}</p>`:'')+(D.again?'<p class="wb-note warn"><b>Print the sheet again.</b> The one on paper is an older version.</p>':'')
    +(D.fail.length?`<p class="wb-note bad">The PO is saved, but ${_ponEsc(D.fail.map(j=>j[1]).join(' and '))} could not be told. <button type="button" class="wb-link" data-do="tell">Try again</button></p>`:''));
}
/* Print the A4 sheet of a draft, from the PO as the server has it now, and note it on the PO. true when the PDF was made. */
async function ponPrint(key){
  let po=null;const no=t=>{showToast(t,true);return false;};
  try{if(_ponOff())throw new Error('no connection');po=await _ponLive(key);}catch(e){return no('No connection. The sheet is only printed from the newest version of the PO, so nothing was printed.');}
  if(!po)return no('This PO is not there any more.');
  _ponHold(po);
  const at=poFlowState(po,{passes:[]}).state;
  if(at==='live')return no(`${po.id} is live already, so this sheet is not used any more. Print the PO from its own page.`);
  if(at==='cancelled')return no(`${po.id} is cancelled.`);
  if(!ponOwns(po)||!['draft','in_progress'].includes(at))return no('This sheet is only for a PO that is not cut yet.');
  try{if(await window.printDocument({type:'po-draft',filename:po.id+'-v'+po.sheetVersion+'.pdf',data:ponSheet(po,{now:Date.now(),by:session.name,bars:_bscBars(po.id),state:ponDraft(po)?'DRAFT':'CUTTING'})})===false)return false;}   // no PDF was made, and the print engine said why: not a print
  catch(e){showToast('The sheet could not be made. '+(e&&e.message||''),true);return false;}
  const bad=await poPrintRecord(Object.assign(po,{fbKey:po.fbKey||po.id}),'draft');
  if(bad)showToast('The sheet was made, but the print could not be noted: '+bad,true);
  return true;
}
/* What the form saved, on the PO page. Nothing for a PO of the old form. */
function ponLine(po){
  if(!ponOwns(po))return'';
  const w=PON_WORK.filter(([k])=>po.work&&po.work[k]).map(k=>k[1]).join(', '),l=[PON_PRIO[po.priority]||'Normal',po.poType==='sample'?'Sample':PON_REASON[po.reason]||'Production',po.oversell?'For overselling':'','Colour '+po.colour,'Extra work '+(w||'none'),po.dueDate?'Due '+po.dueDate.split('-').reverse().join('/'):'',po.sampleRoll?'Fabric '+po.sampleRoll:'','Sheet version '+po.sheetVersion];
  return`<div class="card"><div class="card-title">Order details</div><div style="font-size:14px">${l.filter(Boolean).map(_ponEsc).join(' · ')}</div></div>`;
}
/* The buttons on the PO page, in place of the old Edit PO. */
function ponButtons(po){
  if(!ponOwns(po)||!poCanCreateNow())return'';
  const s=poFlowState(po,{passes:[]}).state,k=_ponEsc(po.fbKey||po.id);
  return(['draft','in_progress'].includes(s)?`<button class="btn-pdf" onclick="ponPrint('${k}').then(()=>{if(viewingPO==='${k}'&&currentPage==='po-detail')renderDetailPage();})">Print draft sheet</button>`:'')+(ponDraft(po)?`<button class="btn-outline" style="font-size:13px" onclick="ponEdit('${k}')">Change PO</button>`:'');
}

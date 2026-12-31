/* po-new.js: New PO, the screen where Afnan, Ammar and Mustafa make a PO, and change one that is still a draft. It opens on what to make next (js/po-suggest.js); a product that is
   picked opens the form beside that list. The form needs a PC, a phone shows the list. Look: css/workbench.css. Prefix: pon.
   Its rules (what comes in, what stops a save, the fields of the PO, the words of the selling panel) are in js/po-work-core.js. Products come only from the Product Library
   (js/product-library.js). What is missing there is asked here and saved there with the PO (ponLib, _ponLibSave). The PO is written by poCreateDraft (js/po-flow-create.js), a change by ponSaveEdit here. The selling numbers come from
   stkPlanNow (js/stock-plan-data.js): nothing is counted here. Document fields, dialogs, notices: docs/claude/po-flow.md, "New PO". */
/* The lines of the extra work on the sheet: [label, text], the vendor jobs in the order the pieces travel. A PO from before `jobs` has one line. */
function ponSheetWork(po,jobs){
  const say=j=>`${PON_WORK.find(w=>w[0]===j.kind)[1]}: ${j.vendor}`,dye=po.work&&po.work.dye,late=dye?jobs.filter(j=>j.after!=='cut'):[],l=jobs.filter(j=>!late.includes(j)).map(say);   // a job of a garment dye PO waits for the dye, unless it is marked for the cut
  if(!jobs.length)return[['Extra work',_ponWorkText([],po.work).join(', ')||'None']];
  return[...l.map((t,i)=>[i?'Then':'Extra work',t]),...dye?[['After stitching','Garment dye']]:[],...late.map(j=>['After the dye',say(j)])];
}
/* The lines only such a PO has: [label, text]. What it does not hold is left out, except the extra work: embellishment.required was also set when the form knew nothing, so that is said and never read as a job. */
function _ponOldLines(po){
  const e=po.embellishment||{},jc=po.jobCopies||{},tick=['embroidery','printing','washing'].filter(k=>jc[k]===true).map(k=>k[0].toUpperCase()+k.slice(1)),recipe=e.required&&e.processType?(PROCESS_TYPES[e.processType]||{}).label||e.processType:'';
  const parts=(po.bundlingParts||[]).filter(p=>p&&p.name&&!(p.name==='Full Garment'&&!p.notes&&(p.dest||'Warehouse')==='Warehouse')).map(p=>p.name+(p.notes?' ('+p.notes+')':'')+(p.dest&&p.dest!=='Warehouse'?' to '+p.dest:'')).join(', ');
  const r=String(po.ratio||'').split(':').map(_ponNum),z=PON_SZ.map(k=>_ponNum(po.sizes&&po.sizes[k])),k=r.findIndex(v=>v>0),ratio=r.length===PON_SZ.length&&k>=0?_ponRatioOf(po)+(r.every((v,i)=>v*z[k]===z[i]*r[k])?'':', rounded'):'';   // the old form rounded it: 40 and 60 became 1:2
  const made=[po.createdBy,/^\d{4}-\d\d-\d\d$/.test(po.createdAt||'')?po.createdAt.split('-').reverse().join('/'):''].filter(Boolean).join(', ');
  const work=po.work&&_ponWorkText([],po.work).length?ponSheetWork(po,po.jobs||[]):[['Extra work',tick.join(', ')||recipe||(e.required===false?'None':'Not written on this PO')],...tick.length&&recipe&&!tick.includes(recipe)?[['Recipe',recipe]]:[]];
  return[['Fabric code',po.fabricCode],['Pattern',_poPattern(po)],...work,['Parts',parts],['Size ratio',ratio],['Supply store',po.store],['Made by',made]].filter(x=>x[1]);
}
/* What one PO sheet prints. Pure: every value comes from the PO. o: {now, by, bars, state, mark, markOk}; mark: the managers' marks, markOk false: they were not read (poPrintMarkNow, js/po-print.js) */
function ponSheet(po,o){
  const on=PON_SZ.filter(z=>_ponNum(po.sizes&&po.sizes[z])),jobs=po.jobs||[],day=s=>/^\d{4}-\d\d-\d\d$/.test(s||'')?s.split('-').reverse().join('/'):'',c=po.sizeChart,dye=!!(po.work&&po.work.dye),r=String(po.ratio||'').split(':'),short=ms=>_poPktDay(ms).split('-').reverse().slice(0,2).join('/'),mk=poPrintMarkNow(po,o.mark,o.markOk!==false);if(!(po.sheetVersion>0)&&!po.priority&&mk.priority==='normal')mk.priority='';   // nobody gave it one
  const more=(po.addNotes||[]).map(n=>`Added ${short(n.at)} by ${n.byName}: ${n.text}`);
  return{id:po.id,documentNumber:po.id,barcode:o.bars||null,priority:mk.priority,hold:mk.hold,sample:po.poType==='sample',state:o.state,name:po.name,code:po.code,fabric:po.fabric,colour:po.colour,colourName:dye&&po.finishedColour?'Colour before dyeing':'Colour',finished:dye?po.finishedColour||'':'',second:_ponTwo(po),roll:po.poType==='sample'?po.sampleRoll||'':'',
    work:po.sheetVersion>0?ponSheetWork(po,jobs):_ponOldLines(po),due:day(po.dueDate),sizes:on.map(z=>[z,_ponNum(po.sizes[z])]),ratio:po.layers>0&&r.length===PON_SZ.length?on.map(z=>r[PON_SZ.indexOf(z)]):null,layers:po.layers||0,total:_ponNum(po.qty),chart:c?(c.rows||[]).map(r=>[r.m,on.map(z=>r.v&&r.v[z]||'')]):[],chartImg:c&&!(c.rows||[]).length?c.img||'':'',
    notes:[mk.said,po.notes||'',...more].filter(Boolean).join('\n'),version:po.sheetVersion||0,chartUnread:!!o.chartUnread,changed:po.sheetVersion>1?po.sheetChange||'':'',printed:day(_poPktDay(o.now)),by:o.by||'',productImage:po.imgFront||'',backImage:po.imgBack||''};
}

/* The sheet of a PO that is still to be cut, with the size chart: a PO of this form has its own copy, an older one shows the chart its product has in the Product Library now. */
async function ponSheetNow(po,o){
  if(ponOwns(po))return ponSheet(po,{...o,state:ponDraft(po)?'DRAFT':'CUTTING'});
  const a=await Promise.race([_plibDoc('articles',String(po.code||'').trim().toUpperCase()||'-'),new Promise(r=>setTimeout(r,4000,'no'))]).catch(()=>'no');
  return ponSheet(Object.assign({},po,{sizeChart:a&&a.sizeChart||null}),{...o,state:poeStageOf(po)==='draft'?'DRAFT':'CUTTING',chartUnread:a==='no'});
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
  const s=await tx.get(doc(db,'articles',code));if(s.exists()&&s.data().active===false)throw _ponStop('This product is retired now. Pick it again to bring it back. Nothing was saved.');
}
async function _ponExtra(S,F){   // the printing recipe and the suggestion of today
  const jobs=ponJobs(S,F);let r=null;
  if(jobs.length){
    if(!printingDataLoaded)try{await loadPrintingData();}catch(e){console.warn('[new po] recipes:',e&&e.message);}
    const is=(a,b)=>String(a||'').toLowerCase()===String(b||'').toLowerCase();
    r=allRecipes.find(x=>is(x.articleCode,F.code))||allRecipes.find(x=>x.articleName&&is(x.articleName,F.name))||null;
  }
  const v=_ponSellNow(F.code,F,S);
  return{emb:ponEmb(jobs,F,r,_lookupRate(F.code)),sug:v&&v.use?{qty:v.use.qty,date:v.use.date}:null};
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
      const again=was.editTry===S.tryId,held={name:was.name,imgFront:was.imgFront,imgBack:was.imgBack||'',sizeChart:was.sizeChart||(S.chart?null:f.sizeChart)},own=Object.assign({},held,{imgFront:was.imgFront||f.imgFront,imgBack:was.imgBack||f.imgBack},S.chart?{sizeChart:f.sizeChart}:{}),same=was.code===f.code;
      if(same)Object.assign(f,own);                                          // the PO keeps the details it was made with; a back picture or a size chart given now is added
      if(same&&!again&&was.sheetVersion===ver&&ponSame(Object.assign(ponFields(ponFromPO(was),F,x),held),f)){out={was:ponSlim(was),po:was,list:[],none:true};return;}   // nothing is different: no new version, and nobody is told
      const old=again&&S.before||Object.assign(ponSlim(was),{printed:ponPrinted(was)});   // old: what people last knew
      if(was.sheetVersion!==ver&&!again)throw Object.assign(_ponStop(PON_OTHER),{po:was});
      if(again&&ponSame(was,f)){out={was:old,po:was,list:ponChanges(old,was)};return;}         // the answer of the first try was lost: it is saved
      if(was.code!==f.code)await _ponArticle(tx,f.code);
      const now=Date.now(),list=ponChanges(was,f),ch=Object.assign({},f,{sheetVersion:was.sheetVersion+1,sheetChange:list.join(', ').slice(0,300),sheetWas:(was.sheetWas||[]).concat({v:was.sheetVersion,qty:was.qty,till:now}).slice(-30),editTry:S.tryId,editedBy:session.name,editedAt:new Date(now).toISOString()});
      const h=phBuildHistoryRow({type:'po_edited',from:'version '+was.sheetVersion,to:'version '+ch.sheetVersion,data:{changes:list.join(', ').slice(0,900)}},{u:session.u,name:session.name,now});
      if(h.error)throw new Error(h.error);
      S.before=old;_ponKeep();
      tx.update(ref,ch);tx.set(doc(db,'pos',key,'history',h.id),h.data);
      out={was:old,po:Object.assign({},was,ch),list:ponChanges(old,f)};
    });
    const held=allPOs.find(p=>(p.fbKey||p.id)===key);if(held)Object.assign(held,out.po);
    return Object.assign({ok:true,id:out.po.id||key,ver:out.po.sheetVersion,printed:out.was.printed||ponPrinted(out.po)},out);
  }catch(e){
    if(e&&e.say)return Object.assign({ok:false,error:e.say},e.po?{code:'other',po:Object.assign({},e.po,{fbKey:key})}:{});
    console.warn('[new po] change:',e);
    return{ok:false,error:e&&e.code==='permission-denied'?'The app did not allow this change. Nothing was saved. Cutting may have started.':'The answer did not come back, so it is not known if the change was saved. Check your connection and press Save changes again: it is not saved twice. Your form is kept.'};
  }
}
/* Who is told. Each one is [who, words when it failed, work]. One that fails never touches the PO; pressed again, the same bell is written again, not a second one. */
const _ponBell=(po,to,kind,title,message,actionUrl,hot)=>{const id=['pon',po.id,kind].join('-');return setDoc(doc(db,'hrm_notifications',id),{id,type:'po_new',source:'po_new',title,message,forUser:to,forRole:'',relatedTo:po.id,createdAt:Date.now(),readBy:[],priority:hot?'high':'normal',actionRequired:true,actionUrl});};
const _ponCut=po=>'po-entry:'+po.id;                                          // the bell opens data entry, where the sheet is printed (ponBellOpen)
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
  if(ed&&ed.list.length&&(ed.printed||ed.was.qty!==po.qty||_ponStr(ed.was.sizes)!==_ponStr(po.sizes)))L.push(['Kashif','Kashif',()=>bell('uzaib','cut',`${po.id} changed, version ${po.sheetVersion}. Print the new sheet.`,`${what}. Changed: ${ed.list.join(', ')}.`,_ponCut(po),true)]);
  if(!ed){const u=po.priority==='urgent';L.push(['Kashif','Kashif',()=>bell('uzaib','cut',u?`URGENT: cut ${po.id} first`:`New PO to cut: ${po.id}`,`${what}.${po.layers?` ${_ponRatioOf(po)} in one layer, ${po.layers} layers.`:''}${po.dueDate?' Due '+po.dueDate.split('-').reverse().join('/')+'.':''} Open it to print the sheet.`,_ponCut(po),u)]);}
  return L;
}
/* A PO of this form was cancelled (cancelPO, js/pos.js, after it is saved). Gives what to say about a bell that failed, or ''. Waits 8 seconds at most: the cancel is done already. */
async function ponTellCancel(po){
  if(!ponOwns(po))return'';
  const n=_ponNum(po.qty),what=`${po.name} (${po.code}), ${n} pieces. Cancelled by ${session.name}.`,L=[['Raees',()=>_ponBell(po,'raees','off-store',`${po.id} was cancelled`,`${what} If trims were set aside for it, put them back.`,'po-registry',true)]];
  L.push(['Kashif',()=>_ponBell(po,'uzaib','off-cut',`${po.id} was cancelled. Do not cut it.`,what,_ponCut(po),true)]);
  if(po.oversell)L.push(['Mustafa',()=>_ponBell(po,'mustafa','off-tu',`${po.id} was cancelled. Take its ${n} pieces off in TU.`,what,'po-registry',true)]);
  const bad=(await Promise.all(L.map(async j=>{let t;try{if(_ponOff())throw new Error('no connection');await Promise.race([j[1](),new Promise((_,no)=>{t=setTimeout(()=>no(new Error('no answer')),8000);})]);return'';}catch(e){console.warn('[new po] cancel notice:',e&&e.message);return j[0];}finally{clearTimeout(t);}}))).filter(Boolean);
  return bad.length?`${bad.join(' and ')} could not be told. Tell ${bad.length>1?'them':'him'} yourself.`:'';
}
/* Deleting a draft of this form (deletePO, js/pos.js) takes its own store request and bells with it. true: the request is there and nothing was given out, so it is no reason to keep the PO. */
async function ponTrail(po){
  if(!ponDraft(po))return false;
  const s=await getDoc(doc(db,'po_issue_requests','PIR-'+po.id));if(s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');
  return s.exists()&&!(s.data().snapshot||[]).some(l=>Number(l.issued)>0);
}
/* One transaction: the PO and its request go together, and only while it is still a draft and nothing was given out. */
async function ponDelete(po){
  const key=po.fbKey||po.id,pir='PIR-'+po.id;
  await runTransaction(db,async tx=>{
    const a=doc(db,'pos',key),b=doc(db,'po_issue_requests',pir),s=await tx.get(a),r=await tx.get(b);
    if(s.exists()&&!ponDraft(s.data()))throw new Error('Cutting has started from it, or it was cancelled. Nothing was deleted.');
    if(r.exists()&&(r.data().snapshot||[]).some(l=>Number(l.issued)>0))throw new Error('Trims were given out for it. Nothing was deleted.');
    if(r.exists())tx.delete(b);tx.delete(a);
  });
  allPoIssueRequests=allPoIssueRequests.filter(r=>r.id!==pir);
  try{const s=await getDocs(query(collection(db,'hrm_notifications'),where('relatedTo','==',po.id)));await Promise.all(s.docs.filter(d=>d.id.startsWith('pon-'+po.id+'-')).map(d=>deleteDoc(doc(db,'hrm_notifications',d.id))));}
  catch(e){console.warn('[new po] bells of a deleted PO:',e&&e.message);}       // one that stays says that the PO was deleted when it is opened
}
/* A bell of this form was opened (_hrmNotifAction, js/shared.js). page: 'po-entry' (data entry) or the store's request page. */
async function ponBellOpen(page,id){
  let key=id.replace(/^PIR-/,''),po=allPOs.find(p=>p.fbKey===key||p.id===key);if(po)key=po.fbKey||po.id;
  try{po=await _ponLive(key);_ponHold(po,key);if(!po){showToast(`${key} was deleted. There is nothing left to do for it.`);return;}}catch(e){}   // no connection: what this page holds
  if(page!=='po-entry')window.openPoIssueDetail(id);
  else if(!po)showToast('No connection, so '+key+' could not be opened.',true);
  else if(['draft','in_progress'].includes(poFlowState(po,{passes:[]}).state)){poeOpen(key);setTimeout(()=>window.scrollTo(0,0),0);}           // data entry goes to its scan box; from a bell the order itself is what is read first
  else window.openPODetail(key);
}
/* A note for the floor after cutting has started, when the PO itself is fixed. Notes are only added, never changed. */
const _PON_ADD=300;
const ponCanAdd=po=>poCanCreateNow()&&po.poStatus!=='complete'&&po.currentStage!=='completed'&&['in_progress','live'].includes(poFlowState(po,{passes:[]}).state);
async function ponAddNote(key){
  const a=await poAsk(`Add a note to ${key}. The floor sees it on the PO and in data entry. It cannot be changed later.`,{field:'text',label:`Note, ${_PON_ADD} characters at most`,required:true,ok:'Add the note'}),text=String(a&&a.value||'').trim();
  if(!text)return false;
  if(text.length>_PON_ADD){showToast(`The note is ${text.length} characters, ${_PON_ADD} is the most. It was not added.`,true);return false;}
  let po=null;
  try{
    if(_ponOff())throw new Error('no connection');
    await runTransaction(db,async tx=>{
      const ref=doc(db,'pos',key),s=await tx.get(ref),d=s.exists()?s.data():null;
      if(!d)throw _ponStop('This PO is not there any more.');
      if(!ponCanAdd(d))throw _ponStop('A note can only be added while the PO is being made. A draft is changed with "Change PO".');
      const l=d.addNotes||[],last=l[l.length-1];
      if(!last||last.by!==session.u||last.text!==text){l.push({at:Date.now(),by:session.u,byName:session.name,text});tx.update(ref,{addNotes:l});}   // the same words again: the answer of the first try was lost
      po=Object.assign({},d,{addNotes:l,fbKey:key});
    });
  }catch(e){showToast(e&&e.say?e.say+' The note was not added.':'The answer did not come back, so it is not known if the note was added. Look at the PO, then try again.',true);return false;}
  const held=allPOs.find(p=>(p.fbKey||p.id)===key);if(held)held.addNotes=po.addNotes;
  let bad=false;
  if(poFlowState(po,{passes:[]}).state==='in_progress')try{await _ponBell(po,'uzaib','note-'+po.addNotes.length,`New note on ${po.id}`,`${session.name}: ${text}`,_ponCut(po),true);}catch(e){console.warn('[new po] note bell:',e&&e.message);bad=true;}
  showToast(bad?'The note is on the PO, but Kashif could not be told. Tell him yourself.':'The note is on the PO.',bad);
  if(currentPage==='po-detail'&&viewingPO===key)renderDetailPage();
  return true;
}

/* ── the selling numbers ── */
let _ponSellRun=null,_ponStep={at:0,t:''},_ponSellR={st:'load',wait:true,why:'The stock and the sales are loading.'},_ponSeeded='';
/* Loads what the selling panel needs, once: the library copy, then Inventory Intel's own load (from its device copy when there is one), the POs this page holds, the stock history.
   Draws nothing and never rejects. Gives {st:'ok',plan}, or {st, why, again} when there are no numbers. Inventory Intel's own screen does the check for newer numbers. */
function ponSellLoad(){
  if(_ponSellRun)return _ponSellRun;
  _ponStep={at:Date.now(),t:''};
  const step=t=>{_ponStep.t=t;},run=async()=>{
    const no=(st,why,again)=>({st,why,again:!!again});
    if(!stkpCan())return no('no','These numbers are for the three who plan production.');
    step('the Product Library');await stkLibrary();
    step('the stock and the sales from Shopify\'s copy');
    for(let i=0;i<4&&!_siLoaded&&(!i||!_siLoadError&&!_siOff.nocopy&&currentPage==='po-create');i++)await loadShopifyData();   // changing the page ends the wait, not the reads: follow them again
    if(!_siLoaded)return no('fail',_siLoadError?'The stock and the sales could not be loaded.':'There is no copy of the stock and the sales on this device, and no connection.',true);
    step('the older sales');await _siFullFromCopy();   // the older sales, when this device has them
    const sig=_plibPosOk()?powPoSig(allPOs):'';if(sig&&sig!==_ponSeeded){_ponSeeded=sig;_plibM=null;siPoSeed(allPOs);}   // a PO was made or changed
    let r=null;step('the stock history');
    for(let i=0;i<6;i++){
      r=stkpState();
      if(r.st==='ask'){await stkLibrary();await new Promise(f=>setTimeout(f,0));}
      else if(r.st==='hist')await(_siHistPromise||_siAxEnsureHistory());
      else if(r.st==='nolib'&&_plibRun)await _plibRun;                             // a new device: the library is still being read
      else break;
    }
    return r.st==='ok'?{st:'ok',plan:r.plan,part:_siLinesPartial()}:r.st==='nostock'?no('nostock',"Today's stock count from Shopify is not here yet."):r.st==='nolib'?no('nolib','The Product Library is not on this device yet.',true)
      :r.st==='few'?no('few',`Only ${r.plan.state.sizeDays} of the last ${STK.inStock} days have a stock count by size, and ${STKD_KNOWN} are needed.`):r.st==='broken'?no('broken','The count could not be made.',true):no('histerr','The stock history could not be read.',true);
  },safe=()=>run().catch(e=>{console.warn('[new po] selling numbers:',e&&e.message);return{st:'fail',why:'The stock and the sales could not be loaded.',again:true};});
  _ponSellRun=safe().then(async r=>{   // one more try by itself, then the reason and a button
    if(!r.again||_ponOff())return r;
    step('everything once more, because the first try failed');await new Promise(f=>setTimeout(f,_PON_AGAIN));if(r.st==='histerr')await _siAxEnsureHistory(true);
    return safe();
  }).then(r=>{_ponSellR=r;_ponSellRun=null;return r;});
  return _ponSellRun;
}
const _PON_AGAIN=1500,_PON_SLOW=8000;
/* After 8 seconds of reading: what is being read, else ''. */
const ponSlow=()=>_ponSellRun&&_ponStep.t&&Date.now()-_ponStep.at>=_PON_SLOW?`This takes longer than usual. Reading ${_ponStep.t}. You can search and fill in a PO already.`:'';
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
const _ponSellNow=(code,F,S)=>code?ponSell(_ponSellR,code,F,F&&ponCapped(S||_ponS,F)?PON_CAP:0):null;

/* ── the form on this device ──
   One form belongs to one tab. Each tab has a place of its own in this browser's storage, groovy-pon:<user>:<place>, and holds its lock while it is open.
   A place whose tab is gone is taken over with the form in it; a second open tab starts a form of its own. So two tabs never save the same form. */
let _ponS=null,_ponTab='qty',_ponPlace=null,_ponBusy=false,_ponKeepBad=false,_ponDone=null,_ponToastT=0,_ponAsk=null,_ponLayer=null,_ponBack=null,_ponPdf='';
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
const _ponRead=key=>{try{const s=JSON.parse(localStorage.getItem(key));return s&&s.v===1&&s.tryId?Object.assign(s,{owe:(s.owe||[]).map(o=>Object.assign(o,{busy:false}))}):null;}catch(e){return null;}};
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
    Object.assign(P,{key,free});if(s){_ponS=Object.assign(ponBlank(s.tryId),s,{on:!!s.on&&key===own});if(!s.ratio)ponLoose(_ponS);}   // a refresh stays in the form; the work of a closed tab waits above the list
    try{sessionStorage.setItem('groovy-pon',key);}catch(e){}
  })();
  return P.run;
}
const _ponState=()=>{_ponMine();return _ponS;};
function _ponKeep(){const P=_ponPlace;if(!P||!P.key)return;_ponS.at=Date.now();try{localStorage.setItem(P.key,JSON.stringify(_ponS));_ponKeepBad=false;}catch(e){_ponKeepBad=true;}}
function _ponPutS(s){_ponTab='qty';_ponUp=_ponUpNew();const owe=_ponS?_ponS.owe:[];return _ponS=Object.assign(s,{owe});}   // another form in this tab. The notices that did not go out yet stay
function _ponShut(){if(_ponS.dirty){_ponS.on=false;_ponKeep();}else _ponWipe();}   // back to the list: what was typed waits, a form that nobody touched is dropped
/* Another page was opened (renderPage, js/shared.js; openPODetail, js/pos.js). */
function ponLeave(){spoStop();spoReset();_ponKitDrop();if(_ponS&&_ponS.on)_ponShut();}
function _ponWipe(){_ponPutS(ponBlank());_ponTidy();}
function _ponTidy(){if(!_ponPlace||!_ponPlace.key)return;if(_ponS.dirty||_ponS.code||_ponS.owe.length)_ponKeep();else try{localStorage.removeItem(_ponPlace.key);}catch(e){}}
const _ponIt=()=>{const S=_ponState();return S.code&&_plibD&&(_plibD.art||_plibD.shop)?_plibModel().by.get(S.code)||null:null;};
const _ponOwn=()=>{const S=_ponS;return!!(S.edit&&S.own&&S.code===S.editCode);};
const _ponF=()=>{
  const it=_ponIt(),S=_ponS,o={pos:_plibPosOk(),now:Date.now(),not:S.edit},F=it?ponFacts(it,o):_ponOwn()?ponFacts(ponOwnItem(S,allPOs.filter(p=>p.code===S.code&&p.poStatus!=='cancelled')),o):null;
  return F&&Object.assign(ponKept(S,ponWith(S,F)),{gaps:it?_ponGaps(S,it):[]});
};
/* What the product misses with what is in the form now: the library's own check (plibGaps). */
function _ponGaps(S,it){
  const v=_plibView(it,true),w=PON_WORK.filter(([k])=>S.work[k]);
  Object.assign(v,{active:true,images:[...v.images,...S.pics],fabricTypes:[S.fab],colour:S.work.dye?S.fin:S.colour,sizes:S.mades||v.sizes,work:S.none||w.length?Object.fromEntries(w.map(([k])=>[k,{vendor:'-'}])):null,sizeChart:S.chart?{img:S.chart,rows:[]}:v.sizeChart,seasons:S.seas||v.seasons});
  return plibGaps(it,v).filter(g=>PON_ASKS(g.k)&&(g.imp||S.type!=='sample'));
}
const _ponPool=()=>_plibD&&(_plibD.art||_plibD.shop)?_plibModel().items.filter(i=>!_plibCap(i)&&i.group!==_PLIB_OLD&&i.group!=='Not a garment'):[];

/* ── the screen ── */
const _ponE=k=>document.getElementById('pon-'+k),_ponEsc=s=>_plibEsc(s);
const _ponTabs=(k,label,opts,req)=>`<span class="wb-lab" id="pon-l-${k}">${label}</span><div class="wb-tabs" id="pon-${k}" data-tabs="${k}" style="--n:${opts.length}" role="radiogroup"${req?' aria-required="true"':''} aria-labelledby="pon-l-${k}"><span class="wb-pill" hidden></span>${opts.map(([v,t])=>`<button type="button" role="radio" data-v="${v}">${t}</button>`).join('')}</div>`;
const _ponErr=k=>`<p class="wb-err" id="pon-e-${k}" role="alert"></p>`;
// A label with where the value came from, and the choice to keep it off the library
const _ponLab=(k,label,only)=>`<div class="pon-l">${label}<span class="wb-mute" id="pon-f-${k}"></span><label class="pon-only" id="pon-o-${k}" hidden><input type="checkbox" data-only="${only}"> Only for this PO</label></div>`;
const _ponTitle=()=>_ponS&&_ponS.edit?'Change '+_ponS.edit:'New production order';
let _ponWas={};
function renderPOCreate(){   // what renderPage puts on the page; ponStart fills it
  _ponWas=_ponHere()?{f:(document.activeElement||{}).id||'',lay:_ponLayer?_ponLayer.id:''}:{};   // the page can be drawn again while someone types (the PO list arrived)
  if(!session.canPO||!poCanCreateNow())return'<div class="empty">Not authorized to create POs.</div>';
  if(!poFlowIsPc())return _spoKitWant()?`<div class="pon-kit" id="pon">${spoShell()}</div>`:`<div class="wb" id="pon"><div class="wb-page pon-page"><p class="wb-note" id="po-create-pc-note"><b>Creating a PO needs a computer.</b> Nothing can be saved from this screen on a phone or tablet.</p>${spoShell()}</div></div>`;
  if(_ponKitWant())return`<div class="pon-kit" id="pon">${_spoKitWant()?spoShell():`<div class="wb"><div class="wb-page pon-page">${spoShell()}</div></div>`}<section id="pon-form" tabindex="-1" aria-label="New PO"></section></div>`;
  return`<div class="wb" id="pon"><div class="wb-page pon-page">
  <div class="pon-head"><button type="button" class="wb-btn wb-press" id="pon-back" data-do="back"><span aria-hidden="true">←</span> Back to all suggestions</button><button type="button" class="wb-btn wb-press" id="pon-sugs" data-do="sugs" aria-expanded="false" aria-controls="spo">Suggestions</button>
    <div class="pon-top"><h1 id="pon-h">${_ponEsc(_ponTitle())}</h1><span class="wb-mute wb-small" id="pon-sub"></span></div><ol class="pon-rail" id="pon-rail" aria-label="Where this PO goes"></ol></div>
  <div class="pon-body">${spoShell()}
  <section class="pon-main" id="pon-form" tabindex="-1" aria-labelledby="pon-h"><div id="pon-msg" role="alert"></div><div id="pon-news" role="status"></div><div id="pon-clash"></div>
  <div class="pon-form">
  <div class="pon-col">
    <div id="pon-warn"></div>
    <div class="pon-prod wb-field" id="pon-w-prod"><div class="wb-pic" id="pon-pic"></div><div id="pon-what"></div>${_ponErr('prod')}</div>
    <div class="pon-sell" id="pon-sell" aria-live="polite"></div>
    <div class="pon-rec" id="pon-rec"></div>
  </div>
  <div class="pon-col" id="pon-mid">
    <div class="pon-tabs" id="pon-tabs" role="tablist" aria-label="Parts of the PO">${[['qty','Quantity'],['fab','Fabric and work'],['det','Product details']].map(([k,t])=>`<button type="button" role="tab" id="pon-t-${k}" data-tab="${k}" aria-controls="pon-p-${k}">${t} <span id="pon-tn-${k}"></span></button>`).join('')}</div>
    <div role="tabpanel" id="pon-p-qty" aria-labelledby="pon-t-qty"><div class="wb-row"><div>${_ponTabs('type','PO type',[['production','Production'],['sample','Sample']])}</div><div data-prod>${_ponTabs('reason','Reason',Object.entries(PON_REASON))}</div>
      <div class="wb-field" id="pon-w-over" data-prod>${_ponTabs('over','For overselling?',[['yes','Yes'],['no','No']],true)}${_ponErr('over')}</div></div>
    <div class="wb-field" id="pon-w-qty"><div class="pon-qtop"><div><label class="wb-lab" for="pon-total">Total pieces</label><input class="wb-in" id="pon-total" data-q="total" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="0"></div><div><label class="wb-lab" for="pon-layers">Layers</label><input class="wb-in" id="pon-layers" data-q="layers" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="0"></div><div class="pon-sug" id="pon-sug"></div></div><p class="wb-small" id="pon-said" role="status"></p>
      <div class="pon-sizes" id="pon-sizes" role="group" aria-label="Pieces of each size"></div>
      <div id="pon-nosize"></div><div class="pon-tot"><span class="pon-lay"><span id="pon-left"></span><span class="wb-bar"><span id="pon-bar"></span></span></span><span id="pon-sum"></span></div>${_ponErr('qty')}<p class="wb-mute wb-small" id="pon-zn"></p></div></div>
    <div role="tabpanel" id="pon-p-fab" aria-labelledby="pon-t-fab"><div class="wb-field pon-ask" id="pon-w-fab">${_ponLab('fab','<label class="wb-lab" for="pon-fab">Fabric type</label>','fab')}<input class="wb-in" id="pon-fab" data-k="fab" maxlength="80" autocomplete="off" placeholder="Search, or type a new one"><div class="pon-chips" id="pon-c-fab"></div>${_ponErr('fab')}<div id="pon-chg-fab"></div></div>
      <div class="wb-field pon-ask" id="pon-w-col">${_ponLab('col','<label class="wb-lab" for="pon-col" id="pon-cl"></label>','col')}<input class="wb-in" id="pon-col" data-k="colour" maxlength="80" autocomplete="off"><div class="pon-chips" id="pon-c-col"></div>${_ponErr('col')}</div>
      <div class="wb-field pon-ask" id="pon-w-fin">${_ponLab('fin','<label class="wb-lab" for="pon-fin">Colour after dyeing</label>','col')}<input class="wb-in" id="pon-fin" data-k="fin" maxlength="60" autocomplete="off"><div class="pon-chips" id="pon-c-fin"></div>${_ponErr('fin')}</div>
      <div id="pon-chg-col" data-prod></div>
      <div data-sample><label class="wb-lab" for="pon-roll">Fabric or roll number</label><input class="wb-in" id="pon-roll" data-k="roll" maxlength="120" autocomplete="off" placeholder="For the sample only"></div>
      <div class="wb-field pon-two" id="pon-w-two"><div><label class="wb-lab" for="pon-fab2">Second fabric (optional)</label><input class="wb-in" id="pon-fab2" data-k="fab2" maxlength="80" list="pon-fabs" autocomplete="off" placeholder="Rib or contrast"></div><div><label class="wb-lab" for="pon-colour2">Its colour</label><input class="wb-in" id="pon-colour2" data-k="colour2" maxlength="80" autocomplete="off"></div><datalist id="pon-fabs"></datalist>${_ponErr('two')}</div>
      <div class="wb-field" id="pon-w-work">${_ponLab('work','<span class="wb-lab" id="pon-l-work">Extra work on this PO</span>','work')}<div class="wb-chk" id="pon-work" role="group" aria-labelledby="pon-l-work">${PON_WORK.map(([k,n])=>`<button type="button" class="wb-press" data-w="${k}">${n}</button>`).join('')}<button type="button" class="wb-press" data-w="none">None</button></div><p class="wb-small" id="pon-order"></p>${_ponErr('work')}<div id="pon-chg-work"></div></div></div>
    <div role="tabpanel" id="pon-p-det" aria-labelledby="pon-t-det"><div class="pon-det">
      <div class="wb-field pon-drop" id="pon-w-pic" data-drop="pics"><span class="wb-lab">Pictures</span><div id="pon-pics"></div>${_ponErr('pic')}</div>
      <div class="wb-field pon-drop" id="pon-w-chart" data-drop="chart" data-prod><span class="wb-lab">Size chart</span><div id="pon-ch-b"></div><div id="pon-chg-chart"></div></div>
      <div class="wb-field" id="pon-w-sizes" data-prod><span class="wb-lab">Sizes it is made in</span><div id="pon-mz"></div>${_ponErr('sizes')}<div id="pon-chg-sizes"></div></div>
      <div class="wb-field" id="pon-w-season" data-prod><span class="wb-lab">When do we sell it?</span><div id="pon-seas"></div><div id="pon-chg-seas"></div></div></div>
      <div id="pon-trims"></div></div>
  </div>
  <div class="pon-col">
    <div>${_ponTabs('prio','Priority <span class="wb-mute" id="pon-why" style="font-weight:400"></span>',Object.entries(PON_PRIO))}</div>
    <div class="pon-more"><div class="wb-field" id="pon-w-due"><label class="wb-lab" for="pon-due">Due date (optional)</label><input class="wb-in" id="pon-due" data-k="due" type="date">${_ponErr('due')}</div><div class="wb-field" id="pon-w-notes"><label class="wb-lab" for="pon-notes">Notes for the floor <span class="wb-mute" id="pon-nn"></span></label><textarea class="wb-in" id="pon-notes" data-k="notes" aria-describedby="pon-nn"></textarea>${_ponErr('notes')}</div></div>
    <div class="pon-foot"><div id="pon-need"></div><div id="pon-lib"></div><div class="pon-act"><button type="button" class="wb-btn key wb-press wb-busy" id="pon-save" data-do="save"><span></span></button><button type="button" class="wb-btn wb-press" data-do="look">Preview sheet</button><button type="button" class="wb-btn wb-press" id="pon-clear" data-do="clear"></button>
      <p class="pon-keys wb-mute"><kbd>Enter</kbd> next box <kbd>Ctrl</kbd> <kbd>Enter</kbd> save <kbd>/</kbd> find <kbd>Esc</kbd> back</p></div></div>
  </div></div></section></div></div>
  <div class="wb-layer" id="pon-done"><div class="wb-modal" role="dialog" aria-modal="true" aria-labelledby="pon-dh"><svg class="wb-tick" viewBox="0 0 52 52" aria-hidden="true"><path pathLength="1" d="M26 3a23 23 0 1 1-.1 0"/><path pathLength="1" d="M15 27l8 8 15-17"/></svg><h2 id="pon-dh"></h2><div class="wb-notes" id="pon-dn" role="status"></div>
    <div class="wb-row"><button type="button" class="wb-btn key wb-press wb-busy" data-do="print" data-first><span>Print sheet</span></button><button type="button" class="wb-btn wb-press" data-do="see">See this PO</button><button type="button" class="wb-btn wb-press" data-do="close">New PO</button></div></div></div>
  <div class="wb-layer" id="pon-ask"><div class="wb-modal" role="dialog" aria-modal="true" aria-labelledby="pon-ah"><h2 id="pon-ah"></h2><p id="pon-at"></p><div class="wb-row"><button type="button" class="wb-btn key wb-press" data-do="close" data-first>Go back</button><button type="button" class="wb-btn wb-press" id="pon-ay" data-do="yes"></button></div></div></div>
  <div class="wb-layer" id="pon-view"><div class="wb-modal wide" role="dialog" aria-modal="true" aria-label="Sheet preview"><div class="wb-row" style="align-items:center"><p>Preview only. Save the PO, then print it.</p><button type="button" class="wb-btn wb-press" data-do="close" data-first style="flex:none">Close</button></div><iframe id="pon-pdf" title="Sheet preview"></iframe></div></div>
  <div class="wb-toast" id="pon-toast" role="status"></div><div class="pon-busy" id="pon-busy" role="status"></div></div>`;
}
/* After renderPage put the form there: fill it, listen on it, and load what it needs. The form can be used at once. */
function ponStart(){
  const R=document.getElementById('pon');if(!R)return;
  _ponLayer=null;if(!_ponFresh.run)_ponFresh.say='';
  spoPlace();const E=_ponE('form');if(!E){spoStart();return;}                               // a phone: the list only
  _ponKit=R.classList.contains('pon-kit')?_ponKitPlace(E):null;
  R.addEventListener('click',_ponClick);E.addEventListener('keydown',_ponKeys);E.addEventListener('paste',_ponPaste);
  if(!_ponKit){E.addEventListener('input',_ponInput);['dragover','dragleave','drop'].forEach(k=>E.addEventListener(k,_ponDrag));}   // the kit's boxes and drop areas answer by themselves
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
  const it=_plibModel().by.get(w.code);if(it&&it.ret){_ponPre=null;_ponRevive(it,()=>{_ponPre=w;_ponWant();_ponDraw();});return false;}
  _ponPre=null;_ponPutS(ponBlank());_ponS.code=w.code;const F=_ponF();
  if(!F){_ponS.code='';spoFind(w.code);_ponSay(`${w.code} is not in the Product Library.`,true);_ponKeep();return true;}
  ponPick(_ponS,F).on=true;if(w.type)ponSet(_ponS,'type',w.type);
  if(w.sizes)ponLoose(Object.assign(_ponS,{sizes:Object.fromEntries(PON_SZ.filter(k=>w.sizes[k]>0).map(k=>[k,String(Math.round(w.sizes[k]))]))}));
  else if(w.qty>0)ponTotal(_ponS,Math.round(w.qty),F);
  Object.assign(_ponS,{from:w.from||null,sug:w.qty>0?{qty:Math.round(w.qty),date:w.from&&w.from.date||_poPktDay()}:null});
  if(PON_PRIO[w.priority])_ponS.prio=w.priority;
  _ponAim();_ponKeep();return true;
}
/* "Product details" opens by itself only when something important is missing that is asked there. */
function _ponAim(){_ponTab=ponCheck(_ponS,_ponF(),'').some(x=>_ponTabOf(x[0])==='det')?'det':'qty';}
/* A retired product was picked: asked once, then the library's own save sets it back to "In use". go: what the pick wanted. */
function _ponRevive(it,go){
  const f=n=>{if(!_ponHere()){if(n)setTimeout(()=>f(n-1),50);return;}
    _ponAskIt(`${it.name} is retired. Bring it back?`,'It is "In use" again in the Product Library, and you can make a PO of it.','Bring it back',async()=>{
      const r=await _plibWrite([{code:it.code,name:it.name,want:{active:[_plibRaw(it.a,'active'),true]}}],true);_plibKeep();
      if(!r.ok&&!r.clash){_ponSay(r.err,true);return;}   // a clash: somebody brought it back meanwhile
      _ponSay(it.name+' is in use again.');spoLoad();go();
    });};f(40);
}
/* The library's own page makes a new product, or gives a code to one that has none. When it is done, New PO opens again with that product. id: the product without a code, or '' for a new one. */
let _ponCome=null;
function _ponMake(id,mode){_ponCome={at:new Date().toISOString(),type:mode==='sample'?'sample':''};location.hash=id?_plibHref('p',id):'#library/new';}
if(window.addEventListener)window.addEventListener('hashchange',()=>{
  const w=_ponCome,h=location.hash,m=/^#library\/p\/([^/]+)/.exec(h),a=w&&m&&_plibD&&_plibD.art&&_plibD.art[decodeURIComponent(m[1])];
  if(!w)return;if(!h.startsWith('#library')){_ponCome=null;return;}
  if(!a||a.createdBy!==session.u||!(a.createdAt>=w.at))return;
  _ponCome=null;setTimeout(()=>ponOpen({code:a.code,type:w.type||undefined}),0);   // after the library has opened its page for this address
});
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
  if(r.F&&!r.F.code){_ponMake(r.code,mode);return;}
  const S=_ponS,it=r.F&&_plibModel().by.get(r.F.code),same=S.code&&r.F&&S.code===r.F.code,open=()=>{S.on=true;spoMode('');_ponKeep();_ponDraw();};
  if(it&&it.ret&&(mode==='swap'||S.dirty&&!S.code)){_ponRevive(it,()=>ponTake(r,mode));return;}
  if(it&&!it.ret&&(mode==='swap'||S.dirty&&!S.code)){S.on=true;_ponChoose(it);spoMode('');_ponDraw();}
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
  const more=F?ponChanges(p,ponFields(S,F,{})).filter(t=>!/^((quantity|XS|S|M|L|XL|2XL) \d|layers |in one layer )/.test(t)):[];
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
  _ponOwedSay();
  if(was===view&&old===code)return null;
  const li=_spo.from,pic=S.on&&li&&li.isConnected&&li.querySelector('img'),at=pic&&pic.getBoundingClientRect();_spo.from=null;
  R.dataset.view=view;R.dataset.code=code;_ponOut(false);_spo.mode='';spoSide(S.on,code||old);
  if(!was)return null;
  _ponMsg('');_ponCalm();if(_ponKit)_ponKit.toast=null;else _ponE('toast').classList.remove('is-open');if(S.on){window.scrollTo(0,0);_ponE('form').focus({preventScroll:true});}
  if(_ponKit)return null;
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
function _ponOut(on){const R=document.getElementById('pon');R.classList.toggle('is-out',on);if(_ponKit)_ponKit.draw();else _ponE('sugs').setAttribute('aria-expanded',on);}
function _ponFind(){if(getComputedStyle(document.getElementById('spo')).visibility==='hidden')_ponOut(true);const q=_spoE('q');if(q){q.focus({preventScroll:true});q.select();}}
function _ponFollow(){   // the library can have changed since the form was filled in (another day, a colleague, the copy on this device was old)
  const S=_ponS,was=[S.base,S.news].map(_ponStr).join();if(_ponBusy||!S.code)return;
  ponSync(S,_ponF());if([S.base,S.news].map(_ponStr).join()!==was)_ponKeep();
}
function _ponDraw(){
  if(!_ponHere())return;
  _ponFollow();const end=_ponTurn();if(_ponKit){_ponKit.draw();return;}
  const S=_ponS,F=_ponF(),smp=S.type==='sample',lock=ponLocked(S),R=document.getElementById('pon');
  _ponE('h').textContent=_ponTitle();
  _ponE('sub').textContent=S.edit?`Version ${S.ver} now`:S.from&&S.from.rank?`From suggestion #${S.from.rank}`:'Gets its number when saved';
  _ponE('save').firstElementChild.textContent=S.edit?'Save changes':'Create draft';_ponE('clear').textContent=S.edit?'Leave it as it was':'Clear';
  _ponPut('rail',PON_NEXT.map(([t,...need],i)=>{const off=need.length&&!need.some(k=>S.work[k]),n=i===2&&!off?ponJobs(S,F).map((j,x)=>{const y=PON_WORK.find(w=>w[0]===j.kind)[1];return x?y.toLowerCase():y;}).join(', '):t;return`<li${i?'':' aria-current="step"'} class="${off?'off':''}">${n}${off?'<small>not needed</small>':''}</li>`;}).join(''));
  R.querySelectorAll('[data-prod]').forEach(e=>{e.hidden=smp;});R.querySelectorAll('[data-sample]').forEach(e=>{e.hidden=!smp;});
  [['type',S.type],['reason',S.reason],['over',S.over],['prio',S.prio]].forEach(([k,v])=>{
    const b=_ponE(k),l=[...b.querySelectorAll('button')],i=l.findIndex(x=>x.dataset.v===v),p=b.firstElementChild;b.dataset.v=k==='prio'?v:'';p.hidden=i<0;p.style.translate=Math.max(i,0)*100+'%';
    l.forEach((x,j)=>{x.setAttribute('aria-checked',i===j);x.tabIndex=j===Math.max(i,0)?0:-1;x.disabled=k==='prio'&&lock&&x.dataset.v!=='urgent';});
  });
  _ponE('why').textContent=smp?'Samples are always Urgent':lock?'Always Urgent for overselling':'';
  R.querySelectorAll('[data-w]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.w==='none'?S.none:S.work[b.dataset.w]===true));
  const jobs=ponJobs(S,F).map(j=>[j.kind,PON_WORK.find(w=>w[0]===j.kind)[1]]);   // a press on a later one sends the pieces there one step earlier
  _ponPut('order',jobs.length<2?'':`Goes to ${jobs.map(([k,n],i)=>i?`then <button type="button" class="wb-link" id="pon-to-${k}" data-to="${k}" aria-label="${n}: go there before ${jobs[i-1][1]}">${n}</button>`:n).join(', ')}. <span class="wb-mute">Press a name to go there earlier.</span>`);
  const D=_plibD||{P:{}},fabs=D.art?_plibModel().fabs:[];
  _ponPut('fabs',fabs.map(f=>`<option value="${_ponEsc(f)}"></option>`).join(''));
  _ponE('cl').textContent=S.work.dye?'Fabric colour before dyeing':'Fabric colour';_ponE('w-fin').hidden=!S.work.dye;
  _ponE('zn').textContent=_ponSizes(F);_ponDet(F);
  R.querySelectorAll('[data-k]').forEach(e=>{const x=S[e.dataset.k]||'';if(e.value!==x)e.value=x;});
  R.querySelectorAll('[data-tab]').forEach(b=>{const on=b.dataset.tab===_ponTab;b.setAttribute('aria-selected',on);b.tabIndex=on?0:-1;_ponE('p-'+b.dataset.tab).hidden=!on;});
  const img=F&&_plibImg(F.imgs[0],400),err=D.P.art&&D.P.art.err&&!D.art;
  _ponPut('pic',img?`<img src="${_ponEsc(img)}" alt="">`:`<span class="wb-mute">${F?'No picture':'Picture'}</span>`);
  _ponPut('what',F?`<b>${_ponEsc(F.name)}</b>${_ponEsc(F.code)}${_ponOwn()&&D.art&&!_ponIt()?'<br><span class="wb-mute">Not in the Product Library any more. The PO keeps its own details.</span>':''}${S.edit?'<br><button type="button" class="wb-link" id="pon-swap" data-do="swap">Change the product</button>':''}`:err?'<p class="wb-err">The products could not be loaded.</p><button type="button" class="wb-link" data-do="lib">Try again</button>':!D.art?'<p class="wb-mute">Loading the Product Library.</p>':'<p class="wb-mute">Pick a product from the suggestions, or search. Its picture, fabric and sizes come from the Product Library.</p>');
  _ponPut('news',S.news.length?`<p class="wb-note warn">${S.news.map(_ponEsc).join(' ')} <button type="button" class="wb-link" id="pon-newsok" data-do="newsok">OK</button></p>`:'');
  _ponRecipe(F);_ponSell();_ponSug();
  _ponPut('warn',[...ponWarn(F),..._ponKeepBad?[['This device cannot keep what you type. Save before you leave the page.']]:[]].map(([t,id,go])=>`<p class="wb-note warn" style="margin-bottom:6px">${_ponEsc(t)}${id?` <button type="button" class="wb-link" data-po="${_ponEsc(id)}">See it</button>`:go?` <button type="button" class="wb-link" id="pon-pos" data-do="${go}">Try again</button>`:''}</p>`).join('')
    +(F&&F.oldies.length?`<p class="wb-mute wb-small">Old style PO still moving: ${F.oldies.map(p=>_ponEsc(p.id)).join(', ')}. Not counted.</p>`:''));
  _ponLight();_ponLockForm();if(end)end();
}
function _ponSizes(F){   // the table; a new one only when the sizes, what the app wants or the last PO differ. The numbers are filled in by _ponLight
  const S=_ponS,on=PON_SZ.filter(z=>!F||F.sizes.on.includes(z)||_ponNum(S.sizes[z])),L=F&&F.last,v=F&&S.type!=='sample'&&_ponSellNow(F.code,F),f=v&&v.use&&v.use.fit,row=(h,g)=>`<span class="rh">${h}</span>`+on.map(z=>`<span>${g(z)}</span>`).join('');
  _ponE('sizes').style.setProperty('--zn',on.length);_ponE('sizes').hidden=!on.length;
  _ponPut('sizes','<span class="rh h1">Size</span>'+on.map(z=>`<label class="h1" for="pon-r-${z}">${z}</label>`).join('')+'<span class="rh">In one layer</span>'+on.map(z=>`<input id="pon-r-${z}" data-r="${z}" inputmode="numeric" autocomplete="off" maxlength="3" placeholder="0">`).join('')
    +'<span class="rh">Pieces</span>'+on.map(z=>`<output class="pc" id="pon-n-${z}" for="pon-r-${z} pon-layers"></output>`).join('')
    +(f&&f.want?row('App wants',z=>f.want[z]?Math.round(f.want[z])+(f.est.includes(z)?'<small>estimate</small>':''):'–'):'')+(L?row('Last PO',z=>_ponNum(L.sizes&&L.sizes[z])||'–'):''));
  return!F?'':[F.sizes.other.length?`It also comes in ${F.sizes.other.join(', ')}. The cutting screen takes XS to 2XL only, so not on this PO.`:'',!F.sizes.known?'The library has no sizes for this product, so all six are shown.':''].filter(Boolean).join(' ');
}
/* ── "Product details": pictures, size chart, sizes, season ── */
const _ponUpNew=()=>({pics:{n:0,bad:[],say:''},chart:{n:0,bad:[],say:''}});
let _ponUp=_ponUpNew();                                                      // what is uploading, and what did not upload. It belongs to the form that is open
function _ponDet(F){
  const S=_ponS,E=_ponEsc,it=_ponIt(),pic=u=>`<img src="${E(_plibImg(u,200))}" alt="">`,chip=(a,on,t)=>`<button type="button" class="wb-press" ${a} aria-pressed="${on}">${t}</button>`;
  const add=(k,t)=>{const U=_ponUp[k];return`<label class="wb-btn wb-press${U.n?' busy':''}"><input type="file" data-up="${k}" id="pon-up-${k}" accept="${_PLIB_PIC.join()}"${k==='pics'?' multiple':''}${U.n?' disabled':''}><span>${U.n?`Uploading ${U.n===1?'1 picture':U.n+' pictures'}`:t}</span></label>${U.n?'':'<span class="wb-mute wb-small">or paste, or drop it here</span>'}${U.say||U.bad.length?`<p class="wb-err" role="alert">${E([U.say,U.bad.length?`${U.bad.map(f=>f.name).join(', ')} did not upload.`:''].filter(Boolean).join(' '))}${U.bad.length?` <button type="button" class="wb-link" id="pon-again-${k}" data-again="${k}">Try again</button>`:''}</p>`:''}`;};
  const own=F?F.imgs.filter(u=>!S.pics.includes(u)):[];
  _ponPut('pics',!F?'':`${own.slice(0,3).map(u=>`<span class="pon-th">${pic(u)}</span>`).join('')}${S.pics.map((u,i)=>`<span class="pon-th new">${pic(u)}<button type="button" class="wb-press" id="pon-x-${i}" data-off="${i}" aria-label="Remove this picture">&times;</button></span>`).join('')}<div class="pon-up">${add('pics',F.imgs.length?'Add a picture':'Choose a picture')}</div>`);
  const c=F&&F.chart;
  _ponPut('ch-b',!F?'':`${c&&c.img?`<span class="pon-th${S.chart?' new':''}">${pic(c.img)}${S.chart?'<button type="button" class="wb-press" id="pon-x-c" data-off="chart" aria-label="Remove the size chart">&times;</button>':''}</span>`:''}<div class="pon-up">${c&&c.rows.length?`<p class="wb-small"><b>${c.rows.length} ${c.rows.length===1?'measure':'measures'}</b> ${E(c.rows.slice(0,3).map(r=>r.m).filter(Boolean).join(', '))}${c.rows.length>3?' and more':''}</p>`:''}${add('chart',c?'Another picture':'Choose a picture')}</div>`);
  const made=S.mades||(F?F.made:[])||[],known=made.length>0,Z=_PLIB_MADE.filter(z=>PON_SZ.includes(z)||made.includes(z)&&z!=='One size'),L=it&&!known?_plibPicks('sizes',it,_plibView(it)):[];
  _ponPut('mz',!F?'':`${L.length?`<div class="pon-chips">${L.map((o,i)=>chip(`data-mz="${E(o.v.join('|'))}" id="pon-mzp-${i}"`,false,E(o.t)+(o.s?`<small>${E(o.s)}</small>`:''))).join('')}</div>`:''}<div class="wb-chk" role="group" aria-label="Sizes it is made in">${Z.map(z=>chip(`data-mzt="${z}" id="pon-mzt-${z}"`,made.includes(z),z)).join('')}</div>`);
  const seas=_ponSeas(),all=_plibSeasons();
  _ponPut('seas',!F?'':`<div class="wb-chk" role="group" aria-label="Seasons">${all.map(s=>chip(`data-sea="${E(s.id)}" id="pon-sea-${E(s.id)}"`,seas.includes(s.id),E(s.name))).join('')}${chip('data-sea="all" id="pon-sea-all"',seas.length===all.length,'All year')}</div>`);
  _ponPut('trims',!F?'':`<p class="wb-small"><b>Trims:</b> ${_ponTrimsSay(F)}${it?` <a class="wb-link" href="${E(_plibHref('p',it.id))}">Open the product in the library</a>`:''}</p>${S.type==='sample'?'<p class="wb-mute wb-small">A sample changes nothing in the Product Library, but a missing picture is added.</p>':''}`);
}
const _ponTrimsSay=F=>F.trims?'the list is there.':F.trims===false?'no list yet. Raees gets a message to fill it when you save.':'not loaded, so it is not known if there is a list.';
const _ponSeas=()=>{const it=_ponIt();return _ponS.seas||it&&it.a&&it.a.seasons||[];};
/* The choices of the library for one box (_plibPicks, js/product-library-fill.js). q: what is typed, when it is not a known fabric. */
function _ponPicks(f,q){
  const it=_ponIt();if(!it)return[];
  const was=_plib.fq;_plib.fq=q||'';try{return _plibPicks(f,it,_plibView(it));}finally{_plib.fq=was;}
}
const _ponChipsOf=(F,f,x,n)=>{   // f: the field of the library, x: what is in the box, n: how many
  const known=f!=='fabricTypes'||!x.trim()||_plibUsed(_plibModel()).fab[_plibNorm(x)];
  return F&&_ponIt()&&(f!=='colour'||!x.trim())?_ponPicks(f,known?'':x).slice(0,n).map(o=>({...o,on:_plibPicked(f,o.v,f==='fabricTypes'?[x]:x)})):[];
};
function _ponChips(F){   // under a box: the likely answers. The colours only until there is one
  const S=_ponS,put=(k,f,x,n)=>{const L=_ponChipsOf(F,f,x,n);
    _ponPut('c-'+k,L.map((o,i)=>`<button type="button" class="wb-press" id="pon-ch-${k}-${i}" data-pick="${k==='col'?'colour':k}" data-v="${_ponEsc([].concat(o.v)[0])}" aria-pressed="${o.on}">${o.dot?`<i style="background:${o.dot}"></i>`:''}<span>${_ponEsc(o.t)}${o.s?`<small>${_ponEsc(o.s)}</small>`:''}</span></button>`).join(''));};
  put('fab','fabricTypes',S.fab,4);put('col','colour',S.work.dye?'-':S.colour,6);put('fin','colour',S.work.dye?S.fin:'-',6);
}
/* Pictures go up the way the library does it (uploadToCloudinary). One that fails stays here and can be tried again. */
async function _ponUpload(k,files){
  const S=_ponS,U=_ponUp,B=U[k],l=k==='chart'?files.slice(0,1):files,no=l.filter(f=>!_PLIB_PIC.includes(f.type)||f.size>_PLIB_PIC_MB*1048576),good=l.filter(f=>!no.includes(f)),code=S.code;
  if(!code)return;
  B.say=no.length?`${no.map(f=>f.name).join(', ')} was not added. Use a JPG, PNG or WebP picture under ${_PLIB_PIC_MB} MB.`:'';B.bad=[];B.n+=good.length;_ponDraw();
  const got=await Promise.all(good.map(f=>uploadToCloudinary(f).catch(e=>{console.warn('[new po] picture:',e&&e.message);return'';})));
  if(_ponUp!==U||_ponS!==S||S.code!==code)return;                            // another form or product is open: the picture belongs to neither
  B.n-=good.length;B.bad=good.filter((f,i)=>!got[i]);const urls=got.filter(Boolean);
  if(urls.length){if(k==='chart')S.chart=urls[0];else S.pics.push(...urls);S.dirty=true;_ponKeep();}
  if(_ponHere())_ponDraw();
}
const _ponPics=l=>[...l||[]].filter(f=>/^image\//.test(f.type));
function _ponDrag(e){   // a picture is dragged over the form: it can be dropped on its box, and nowhere else does the browser open it
  if(!e.dataTransfer||![...e.dataTransfer.types].includes('Files'))return;e.preventDefault();
  const b=e.target.closest&&e.target.closest('[data-drop]');document.querySelectorAll('#pon [data-drop]').forEach(x=>x.classList.toggle('over',x===b&&e.type==='dragover'));
  if(e.type==='drop'&&b)_ponUpload(b.dataset.drop,[...e.dataTransfer.files]);
}
function _ponPaste(e){
  const l=_ponPics(e.clipboardData&&e.clipboardData.files);if(!l.length||_ponTab!=='det')return;
  e.preventDefault();const b=e.target.closest&&e.target.closest('[data-drop]');_ponUpload(b?b.dataset.drop:'pics',l);
}
/* ── what goes to the library with this PO ── */
/* Has the product everything important when this is saved, as far as the library can know? Then the PO is its approval. */
function _ponMayOk(it,want){
  const v=_plibView(it,true);Object.keys(want).forEach(f=>{v[f]=want[f][1];});
  return!!it.code&&!it.two&&!it.ret&&!plibApproved(it.a)&&!!_plibD.shop&&_plibChecks(v).every(c=>!c[2]||_plibHas(it,v,c[0])===true);
}
const _ponLibWord=f=>({images:'picture',fabricTypes:'fabric type',colour:'colour',sizes:'sizes',work:'extra work',sizeChart:'size chart',seasons:'season'})[f];
const _ponAnd=l=>l.length>1?l.slice(0,-1).join(', ')+' and '+l[l.length-1]:l[0]||'';
function ponLibSay(want){   // {adds, changes} in words
  const w=x=>x&&PON_WORK.filter(([k])=>x[k]).map(([k,n])=>`${n}${x[k].vendor?` (${x[k].vendor})`:''}`).join(', ')||'none',say=(k,x)=>k==='work'?w(x):_plibSay(k,x),f=Object.keys(want),is=k=>k!=='images'&&_plibStr(want[k][0])!=='null';
  return[_ponAnd(f.filter(k=>!is(k)).map(_ponLibWord)),_ponAnd(f.filter(is).map(k=>`${_ponLibWord(k)} from ${say(k,want[k][0])} to ${say(k,want[k][1])}`))];
}
/* A library value that is about to change: the old one, the new one and the two-way choice, where it was made and again beside the save button. */
const _PON_CHG={fab:['fab','Fabric type'],col:['col','Fabric colour'],work:['work','Extra work'],sizes:['sizes','Sizes it is made in'],chart:['chart','Size chart'],seas:['seas','Season']};
function _ponVal(f,x){
  if(f==='work')return x&&PON_WORK.filter(([k])=>x[k]).map(([k,n])=>`${n}${x[k].vendor?` (${x[k].vendor})`:''}`).join(', ')||'none';
  if(f==='sizeChart')return x&&(x.rows||[]).length?`${x.rows.length} measures${x.img?' and a picture':''}`:x&&x.img?'a picture':'none';
  return _plibSay(f,x);
}
function _ponChgHtml(q,at){
  const b=(v,t)=>`<button type="button" class="wb-press" id="pon-lg-${at}-${q.k}-${v}" data-lib="${q.k}" data-v="${v}" aria-pressed="${q.go===(v==='lib')}">${t}</button>`,say=x=>q.f==='sizeChart'&&x===q.nw?'the new picture':_ponVal(q.f,x);
  return`<div class="pon-chg" role="group" aria-label="${_PON_CHG[q.k][1]}: only this PO, or change the library"><p><b>${_PON_CHG[q.k][1]}</b> Library: <s>${_ponEsc(say(q.had))}</s> This PO: <b>${_ponEsc(say(q.nw))}</b></p><div>${b('po','Only this PO')}${b('lib','Change in library')}</div></div>`;
}
function _ponNoSizeSay(F){
  const l=F?ponNoSize(_ponS,F):[];
  _ponPut('nosize',l.length?`<p class="pon-nosize" role="status"><b>No ${_ponAnd(l)} in this PO.</b> ${l.map(z=>`<button type="button" class="wb-link" id="pon-add-${z}" data-add="${z}">Add ${z}</button>`).join(' ')}</p>`:'');
}
function _ponLibTell(F){   // {asks: what this PO has for the library, text: what is saved there with it}
  const S=_ponS,it=_ponIt();if(!it)return{asks:[],text:''};
  const want=ponLib(S,F),[adds,changes]=ponLibSay(want),ok=S.type!=='sample'&&_ponMayOk(it,want);
  return{asks:ponAsks(S,F),text:[adds&&'adds '+adds,changes&&'changes '+changes,ok&&'marks it approved'].filter(Boolean).join('; ')};
}
function _ponLibLine(F){
  const S=_ponS,it=_ponIt(),{asks,text}=_ponLibTell(F),chg=asks.filter(q=>q.change);
  ['fab','col','work'].forEach(k=>{const q=asks.find(x=>x.k===k),show=q?!q.change:!!(S.only[k]&&it);(k==='col'?['col','fin']:[k]).forEach(b=>{const e=_ponE('o-'+b);e.hidden=!show||k==='col'&&(b==='fin')!==!!S.work.dye;e.firstElementChild.checked=!!S.only[k];});
    _ponE('f-'+(k==='col'&&S.work.dye?'fin':k)).textContent=ponFrom(S,F,k);});if(S.work.dye)_ponE('f-col').textContent='';
  Object.keys(_PON_CHG).forEach(k=>{const q=chg.find(x=>x.k===k);_ponPut('chg-'+k,q?_ponChgHtml(q,'at'):'');});
  const line=text?`<p class="wb-small"><b>Saved to the Product Library with this PO:</b> ${_ponEsc(text)}.</p>`:'';
  _ponPut('lib',(chg.length?`<div class="pon-chgs">${chg.map(q=>_ponChgHtml(q,'save')).join('')}</div>`:'')+line);
}
/* What somebody else changed meanwhile, in words, or ''. o: as in _ponLibSave. */
const ponTheirs=o=>o.theirs.length?`Somebody else changed this in the Product Library meanwhile, and theirs stays: ${o.theirs.map(([f,x])=>`${_ponLibWord(f)}, ${x}`).join('; ')}. ${o.id} keeps what you typed.`:'';
/* Save the details after the PO. o: {id: the PO, code, name, want, theirs, mark: it was to be approved with it}. A detail that somebody else changed meanwhile stays theirs. Gives '' when it is done, else why not; o.want is what is still to do. */
async function _ponLibSave(o){
  let no=!!o.sample;const here=()=>!!(_plibD&&_plibD.art&&(_plibD.shop||!o.mark));
  if(!here())await _plibLoad();if(!here())await _plibLoad('failed');         // after a refresh the library is not here yet
  if(!here())return'The Product Library did not load.';
  for(let i=0;i<9;i++){
    const it=_plibModel().by.get(o.code),ok=!no&&!!it&&_ponMayOk(it,o.want);
    if(!Object.keys(o.want).length&&!ok)return'';
    const r=await _plibWrite([{code:o.code,name:o.name,want:o.want,approve:ok}],true);
    if(r.ok){_plibKeep();o.done=true;o.ok=ok;return'';}
    if(r.clash){r.clash.forEach(c=>{o.theirs.push([c.f,_plibSay(c.f,c.theirs)]);delete o.want[c.f];});continue;}
    if(ok&&/^Still needed/.test(r.err)){no=true;continue;}                    // it changed meanwhile, and something important is gone: saved without the mark
    return r.err;
  }
  return'It could not be saved.';
}
const _PON_PLACES=['prod','pic','sizes','qty','over','fab','col','fin','work','two','due','notes'],_PON_NEED={prod:'Product',pic:'Picture',sizes:'Sizes',fin:'Colour after dyeing',chart:'Size chart',trims:'Trims, by Raees',season:'Season',qty:'Quantity',over:'Overselling, yes or no',fab:'Fabric type',col:'Fabric colour',work:'Extra work',two:'Second fabric',due:'Due date',notes:'Shorter note'};   // the places that can be wrong
const _ponTabOf=k=>['qty','over'].includes(k)?'qty':['fab','col','fin','work','two'].includes(k)?'fab':['pic','sizes','chart','trims','season'].includes(k)?'det':'';
const _ponSoft=(S,F)=>[...F.gaps.filter(g=>!g.imp).map(g=>g.k),...S.due?[]:['due'],...S.notes.trim()?[]:['notes']];   // good to add, never needed
function _ponLight(){   // runs on every key
  if(_ponKit){_ponKit.draw();return;}
  const S=_ponS,F=_ponF(),lay=_ponSum(S.ratio),l=_ponNum(S.layers),t=_ponNum(S.total),no=ponCheck(S,F,_poPktDay()),bad=no.map(x=>x[0]),at=document.activeElement,put=(e,v)=>{if(e&&e.value!==v)e.value=v;};
  document.querySelectorAll('#pon-sizes [data-r]').forEach(e=>{put(e,S.ratio[e.dataset.r]||'');_ponE('n-'+e.dataset.r).textContent=_ponNum(S.sizes[e.dataset.r])||'–';});
  put(_ponE('layers'),S.layers);if(at!==_ponE('total')||!S.typed&&!S.total)put(_ponE('total'),_ponWhole(S.typed)?S.total||S.typed:S.typed);   // the box keeps what is typed until it is left
  _ponE('left').textContent=S.loose?'No ratio yet':lay?`${lay} of ${POW_LAYER} in one layer`:`Up to ${POW_LAYER} pieces in one layer`;_ponE('left').classList.toggle('wb-err',lay>POW_LAYER);
  _ponE('sum').innerHTML=`${l&&lay?`${l} ${l===1?'layer':'layers'} × ${lay} = `:''}<b>${t.toLocaleString('en-US')}</b> ${t===1?'piece':'pieces'}`;_ponE('bar').style.setProperty('--v',Math.min(1,lay/POW_LAYER));
  _ponE('said').textContent=ponSaid(S);
  const [n,li]=ponNoteLen(S);_ponE('nn').textContent=`${n} of ${PON_NOTE}${li>PON_NOTE_LINES?', '+li+' lines':''}`;_ponE('nn').classList.toggle('wb-err',n>PON_NOTE||li>PON_NOTE_LINES);
  const soft=F?_ponSoft(S,F):[],link=(k,t)=>`<button type="button" class="wb-link" id="pon-g-${k}" data-need="${k}">${t||_PON_NEED[k]}</button>`;
  _ponPut('need',F&&(no.length||soft.length)?(no.length?`<h2>Still needed</h2><ul class="pon-need">${bad.map(k=>`<li>${link(k)}</li>`).join('')}</ul>`:'')+(soft.length?`<p class="wb-mute pon-good"><span>Good to add:</span> ${soft.filter(k=>!bad.includes(k)).map(k=>link(k,k==='notes'?'Notes':'')).join(' ')}</p>`:''):'');
  ['qty','fab','det'].forEach(k=>{   // a number, with "!" when something important is among them
    const n=F?bad.filter(b=>_ponTabOf(b)===k).length:0,m=n+soft.filter(b=>_ponTabOf(b)===k).length,e=_ponE('tn-'+k);e.textContent=n?'! '+m:m||'';e.className=n?'wb-tag':m?'pon-soft':'';if(m)e.setAttribute('aria-label',`${m} missing${n?`, ${n} needed`:''}`);else e.removeAttribute('aria-label');
  });
  _ponChips(F);_ponNoSizeSay(F);if(F)_ponLibLine(F);else _ponPut('lib','');
  _ponClashDraw(F);
  _PON_PLACES.forEach(k=>{const w=_ponE('w-'+k);if(!w.classList.contains('is-error'))return;if(!bad.includes(k)){w.classList.remove('is-error','wb-shake');_ponE('e-'+k).textContent='';}else _ponE('e-'+k).textContent=no.find(x=>x[0]===k)[1];});
}
function _ponShowTab(k){if(k&&k!==_ponTab){_ponTab=k;_ponDraw();}}
/* To the box of one thing that is still needed. x: a line of ponCheck. */
function _ponGo(x){
  const S=_ponS,F=_ponF(),f=x[2]||x[0];_ponShowTab(_ponTabOf(x[0]));if(_ponKit){_ponKit.go(x[0],f==='ratio'?'r-'+((F?F.sizes.on:PON_SZ).reduce((a,z)=>_ponNum(S.ratio[z])>_ponNum(S.ratio[a])?z:a)):f);return;}
  const el=f==='ratio'?_ponE('r-'+((F?F.sizes.on:PON_SZ).reduce((a,z)=>_ponNum(S.ratio[z])>_ponNum(S.ratio[a])?z:a))):f==='over'||f==='work'?_ponE(f).querySelector('button'):f==='prod'?_ponE('form'):f==='pic'?_ponE('up-pics'):f==='chart'?_ponE('up-chart'):f==='sizes'||f==='season'?_ponE('w-'+f).querySelector('button'):f==='trims'?_ponE('trims').querySelector('a'):_ponE(f);
  if(el)el.focus({preventScroll:true});(_ponE('w-'+x[0])||el).scrollIntoView({block:'nearest'});
}
function _ponRecipe(F){
  const r=F&&ponRecipe(F.last),E=_ponEsc;
  _ponPut('rec',`<h2>Recipe book</h2>`+(r?`<p>${E(r.id)}, ${r.qty} pieces${r.days?`, ${r.days} ${r.days===1?'day':'days'} from start to QC`:''}<span class="z"><br>${E(PON_SZ.filter(z=>_ponNum(r.sizes[z])).map(z=>z+' '+r.sizes[z]).join(', ')||'No sizes on it')}</span><br>${E(r.fab)}${r.work?', '+E(r.work):''}${r.slow?`<br>Slowest: ${E(r.slow[0])}, ${r.slow[1]} days`:''}${r.done&&r.days?'':'<br><span class="wb-mute">Real days show here once a PO finishes.</span>'}</p><button type="button" class="wb-link" data-do="last">Use last settings</button>`
    :`<p class="wb-mute">${!F?'Pick a product to see its last PO.':F.first===null?'The PO list did not load.':'First PO for this product. It starts learning from here.'}</p>`));
}
function _ponSell(){
  if(!_ponHere())return;if(_ponKit){_ponKit.draw();return;}
  const e=_ponE('sell'),S=_ponS,E=_ponEsc,F=_ponF();
  if(!F||S.type==='sample'){e.className='pon-sell';_ponPut('sell',F?'<h2>Selling</h2><p class="wb-mute">A sample is not counted against sales.</p>':'<p class="wb-mute">Pick a product to see how it is selling.</p>');return;}
  const v=_ponSellNow(F.code,F);e.className='pon-sell '+v.cls;
  _ponPut('sell',`<h2><i class="wb-dot ${v.cls}"></i><span>${E(v.head)}</span></h2>${v.say.map(t=>`<p>${E(t)}</p>`).join('')}${v.again?'<button type="button" class="wb-link" data-do="sell">Try again</button>':''}${v.link&&F.gaps.some(g=>g.k==='season')?'<button type="button" class="wb-link" id="pon-seasn" data-need="season">Set its season</button>':''}`
    +(v.dl?`<dl class="wb-dl">${v.dl.map(([a,b])=>`<dt>${a}</dt><dd>${E(b)}</dd>`).join('')}</dl><table class="pon-zt"><thead><tr><th scope="col">Size</th>${v.rows.map(r=>`<th scope="col">${E(r[0])}</th>`).join('')}</tr></thead><tbody><tr><th scope="row">Stock</th>${v.rows.map(r=>`<td${Number(r[1])<=0?' class="out"':''}>${E(r[1])}</td>`).join('')}</tr><tr><th scope="row">Days left</th>${v.rows.map(r=>`<td${r[2]==='Out'?' class="out"':''}>${E(r[2])}</td>`).join('')}</tr></tbody></table>
    ${ponFreshHtml(Date.now(),'pon-fresh')}`:''));
}
function _ponSug(){
  if(!_ponHere()||_ponKit)return;
  const S=_ponS,F=_ponF(),v=F&&_ponSellNow(F.code,F),dr=F&&F.open.find(p=>_ponWord(p)==='a draft'),use=!dr&&v&&v.use,mute=t=>`<span class="wb-mute">${t}</span>`,cap=ponCapped(S,F);
  _ponPut('sug',S.type==='sample'?mute('Samples have no suggested quantity'):!F?mute('Pick a product for a suggestion'):dr?`<span><b>${_ponEsc(dr.id)}</b>, a draft of ${_ponEsc(dr.createdBy||'someone')}, has ${_ponNum(dr.qty)} pieces already.</span><button type="button" class="wb-press" id="pon-dr" data-po="${_ponEsc(dr.fbKey||dr.id)}">See it</button>`
    :cap?(use?`<button type="button" class="wb-press" data-do="use">Use these ${use.qty}</button>`:'')+'<span>Test run</span>'+PON_TEST.map(n=>`<button type="button" class="wb-press" data-n="${n}">${n}</button>`).join('')+mute(`${PON_CAP} at most ${S.reason==='new_drop'?'on a new drop':F.first?'on a first PO':'until the PO list is here'}`)
    :use?`<button type="button" class="wb-press" data-do="use">Use these ${use.qty}</button>${mute(_ponEsc(powFitSay(use.fit).join('. '))+`.${use.small?` Fewer than ${STK.minPO} counted: small for a PO.`:''}`)}`:mute(v&&v.dl?v.make>0?'No suggestion for this product':'Enough for now, nothing to add':_ponSellR.wait?'The suggestion is loading':'No suggestion'));
}

/* ── movement, dialogs ── */
const _ponFocus=k=>{if(_ponKit){_ponKit.go('',k);return;}const e=_ponE(k);if(e)e.focus({preventScroll:true});};
const _ponReplay=(e,c)=>{e.classList.remove(c);void e.offsetWidth;e.classList.add(c);};
function _ponSay(t,bad){if(_ponKit){_ponKit.say(t);return;}const e=_ponE('toast');if(!e){showToast(t,!!bad);return;}e.textContent=t;e.classList.add('is-open');clearTimeout(_ponToastT);_ponToastT=setTimeout(()=>e.classList.remove('is-open'),3500);}
function _ponMsg(t,id){   // id: the PO that is in the way: look at it, or make another one from this form
  if(_ponKit){_ponKit.msg=t?{text:t,id:id||''}:null;_ponKit.draw();if(t)_ponKit.go('msg','');return;}
  _ponPut('msg',t?`<p class="wb-note bad">${_ponEsc(t)}${id?` <button type="button" class="wb-link" data-po="${_ponEsc(id)}">See ${_ponEsc(id)}</button> <button type="button" class="wb-link" data-do="another">Make a new PO from this form</button>`:''}</p>`:'');if(t)_ponE('msg').scrollIntoView({block:'nearest'});}
function _ponShow(k){   // the focus goes in, stays in, and comes back
  if(_ponKit){_ponKit.show(k);return;}
  const e=_ponE(k);if(!e)return;_ponHide();_ponBack=document.activeElement;_ponLayer=e;
  [...e.parentNode.children].forEach(x=>{if(x!==e&&!x.matches('.wb-toast,.pon-busy'))x.inert=true;});
  e.classList.add('is-open');(e.querySelector('[data-first]')||e.querySelector('button')).focus({preventScroll:true});
}
function _ponHide(){
  if(_ponKit){_ponKit.hide();return;}
  const e=_ponLayer;if(!e)return;_ponLayer=null;[...e.parentNode.children].forEach(x=>{x.inert=false;});e.classList.remove('is-open');
  if(_ponPdf){URL.revokeObjectURL(_ponPdf);_ponPdf='';_ponE('pdf').removeAttribute('src');}
  const b=_ponBack&&(_ponBack.isConnected?_ponBack:document.getElementById(_ponBack.id));if(b)b.focus({preventScroll:true});
}
function _ponAskIt(h,t,yes,go){if(_ponKit){_ponAsk=[h,t,yes,go];_ponKit.ask={h,t,yes};_ponShow('ask');return;}_ponE('ah').textContent=h;_ponE('at').textContent=t;_ponE('ay').textContent=yes;_ponAsk=[h,t,yes,go];_ponShow('ask');}
async function _ponWait(btn,work){if(_ponKit)return _ponKit.wait(btn,work);btn.setAttribute('aria-disabled','true');const t=setTimeout(()=>btn.setAttribute('aria-busy','true'),300);try{return await work;}finally{clearTimeout(t);btn.removeAttribute('aria-busy');btn.removeAttribute('aria-disabled');}}

/* ── typing and pressing ── */
function _ponInput(e){
  const t=e.target,d=t.dataset;
  if(d.up){const l=[...t.files];t.value='';if(l.length)_ponUpload(d.up,l);return;}
  _ponType(d,d.only?t.checked:t.value);
}
function _ponType(d,v){   // d: which box (its data-), v: what is in it now
  const S=_ponS;
  if(d.only){S.only[d.only]=v;S.dirty=true;_ponLight();_ponKeep();return;}
  if(!d.k&&!d.r&&!d.q)return;const x=v.trim();
  if(d.k)S[d.k]=v;
  else if(d.q==='total'){   // what is not a whole number stays in its box and stops the save; it never becomes another number
    if(_ponNum(x))ponTotal(S,_ponNum(x),_ponF());else{S.typed=x;if(/^0*$/.test(x)){if(S.loose)Object.assign(S,{loose:false,ratio:{}});S.layers='';ponCount(S);}}   // 0 or nothing means no pieces at all
  }else{
    if(S.loose&&_ponWhole(x))ponRefit(S);
    S.typed='';if(d.r){S.ratio[d.r]=x;S.hand=true;}else S.layers=x;
    if(!S.loose)ponCount(S);
  }
  if(!d.k){const no=ponCheck(S,_ponF(),''),q=no.find(y=>y[0]==='qty'&&(_ponSum(S.ratio)>POW_LAYER||/^Whole/.test(y[1])));if(q)_ponMark([q]);}   // these two are said at once
  S.dirty=true;
  _ponLight();_ponKeep();
}
function _ponChoose(it,yes){
  const S=_ponS;if(!yes&&S.last&&S.last!==it.code&&ponTold(S)){_ponAskIt('Change the product?','The note, the due date, the answer about overselling, and pictures and seasons that you added were for the old product. They will be emptied.','Change it',()=>_ponChoose(it,true));return;}
  S.code=it.code;_ponUp=_ponUpNew();ponPick(S,_ponF());S.dirty=true;_ponAim();_ponMsg('');_ponKeep();_ponDraw();
}
function _ponFill(o,say){Object.assign(_ponS,o,{dirty:true});_ponKeep();_ponDraw();if(!_ponKit)_ponReplay(_ponE('sum'),'wb-num');if(say)_ponSay(say);}
function _ponClick(e){
  const at=k=>e.composedPath().some(x=>x.id===k);                            // the path of the press: the button may have been drawn again since
  if(at('spo')&&!at('pon-rest')&&!at('pon-owed'))return;                                       // the list has its own (js/po-suggest.js)
  if(e.composedPath().some(x=>x.classList&&x.classList.contains('pon-kit'))&&(at('pon-form')||_spo.kit&&at('spo')))return;   // the kit's buttons call _ponPress; that press may have left the page by now
  if(at('pon-form')||_ponKit&&e.target.id==='pon')_ponOut(false);
  const b=e.target.closest('button');if(!b||b.disabled)return;
  const box=b.closest('[data-tabs]');_ponPress(box?{tabs:box.dataset.tabs,v:b.dataset.v}:b.dataset,b);
}
function _ponPress(d,b){   // d: what the button is for (its data-), b: the button, or in the kit screen the name of what it does
  const S=_ponS,F=_ponF();
  if(d.tabs){ponSet(S,d.tabs,d.v);S.dirty=true;_ponKeep();_ponDraw();return;}
  if(d.tab){_ponShowTab(d.tab);return;}
  if(d.need){_ponGo(ponCheck(S,F,_poPktDay()).find(y=>y[0]===d.need)||[d.need]);return;}
  const put=()=>{S.dirty=true;_ponKeep();_ponDraw();};
  if(d.pick){S[d.pick]=d.v;put();return;}
  if(d.add){ponAdd(S,d.add,F);put();return;}
  if(d.lib){ponSayLib(S,d.lib,d.v==='lib',F);put();return;}
  if(d.again){_ponUpload(d.again,_ponUp[d.again].bad);return;}
  if(d.off){if(d.off==='chart')S.chart='';else S.pics.splice(Number(d.off),1);put();_ponFocus(d.off==='chart'?'up-chart':'up-pics');return;}
  if(d.mz||d.mzt){   // the sizes it is made in. The wanted pieces are laid again over them (ponMades)
    const had=S.mades||F.made||[],l=d.mz?d.mz.split('|'):had.includes(d.mzt)?had.filter(z=>z!==d.mzt):[...had,d.mzt];was=S.total;
    ponMades(S,F,_PLIB_MADE.filter(z=>l.includes(z)));put();if(_ponNum(was)||_ponNum(S.total))_ponSay(ponSaid(S)||`The pieces are as they were: ${S.total||0}.`);return;
  }
  if(d.sea){const all=_plibSeasons().map(s=>s.id),had=_ponSeas();S.seas=d.sea==='all'?had.length===all.length?[]:all:all.filter(s=>s===d.sea?!had.includes(s):had.includes(s));put();return;}
  if(d.w){const dye=S.work.dye;if(d.w==='none'){S.none=!S.none;if(S.none)S.work={};}else{S.work[d.w]=!S.work[d.w];if(S.work[d.w])S.none=false;}ponDyed(S,dye);put();return;}
  if(d.to){const l=ponJobs(S,F).map(j=>j.kind),i=l.indexOf(d.to);l.splice(i-1,2,l[i],l[i-1]);S.order=l;put();return;}
  if(d.n){const had=_ponSum(S.ratio),L=F.last;ponTotal(S,Number(d.n),F);_ponFill({},had?'':L&&_ponSum(L.sizes)?'Sizes as on '+L.id+(PON_SZ.some(z=>_ponNum(S.ratio[z])&&!_ponNum(L.sizes[z]))?', and the other sizes it is made in.':'.'):'Standard ratio, check it.');return;}
  if(d.po){window.openPODetail(d.po);return;}
  const go=_PON_DO[d.do];if(go&&!(_ponKit?_ponKit.waits[d.do]:b.getAttribute('aria-disabled')==='true'))go(b,S,F);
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
  mine:(b,S)=>{const n=ponFromPO(S.clash.po);Object.assign(S,{ver:n.ver,editCode:n.editCode,own:n.own,clash:null,dirty:true});_ponKeep();_ponMsg('');_ponDraw();_ponFocus('save');_ponSay('Your numbers stay. Press Save changes to put them on the PO.');},
  another:(b,S)=>{Object.assign(S,{tryId:_ponNew(),tried:[],before:null,made:false});_ponKeep();_ponMsg('');_ponFocus('save');_ponSay('This form makes a new PO now. Press Create draft.');},
  pos:async b=>{if(_posLoadAt===null){_ponSay('The PO list is still loading.');return;}await _ponWait(b,_ponPosAll());_ponDraw();if(_plibPosOk())_ponSellPaint(ponSellLoad());else _ponSay('The PO list did not load. Check your connection.',true);},
  sell:()=>_ponSellPaint(ponSellAgain()),
  fresh:()=>{ponRefresh();},
  use:(b,S,F)=>{const u=_ponSellNow(S.code,F).use;S.hand=false;ponLay(S,u.fit);_ponFill({moved:'',sug:{qty:u.qty,date:u.date}});},
  last:(b,S,F)=>{const L=F.last,j=ponWorkOf(L),dye=j&&j.dye,z=Object.fromEntries(F.sizes.on.filter(k=>_ponNum(L.sizes&&L.sizes[k])).map(k=>[k,String(L.sizes[k])])),some=Object.keys(z).length>0,w=F.workFrom===L.id||!j?S.work:j;
    if(some)ponRefit(Object.assign(S,{sizes:z,hand:false}));_ponFill({fab:L.fabric||S.fab,colour:dye&&!L.finishedColour?S.colour:L.colour||S.colour,fin:L.finishedColour||S.fin,fab2:L.fabric2&&L.fabric2.type||S.fab2,colour2:L.fabric2&&L.fabric2.colour||S.colour2,work:w,order:(L.jobs||[]).map(x=>x.kind),none:!Object.keys(w).length&&!!(j||S.none)},`Filled from ${L.id}.${some?'':' It has no sizes that fit, so the pieces stay as they were.'}`);},
  look:async(b,S,F)=>{if(!F){_ponSay('Pick a product first.',true);return;}
    try{const po=Object.assign(ponFields(S,F,{}),{id:S.edit||'Not saved',sheetVersion:S.edit?S.ver+1:1}),see=navigator.pdfViewerEnabled!==false,r=await _ponWait(b,window.printDocument({type:'po-draft',filename:'Preview.pdf',data:ponSheet(po,{now:Date.now(),state:'NOT SAVED'}),...see?{deliver:'blob'}:{}}));if(r===false)return;if(!see){_ponSay('This browser cannot show a PDF, so the preview was downloaded.');return;}_ponShow('view');_ponPdf=URL.createObjectURL(r.blob);if(_ponKit)_ponKit.draw();else _ponE('pdf').src=_ponPdf;}
    catch(e){_ponSay('The preview could not be made. '+(e&&e.message||''),true);}},
  print:b=>_ponWait(b,ponPrint(_ponDone.id)).then(ok=>{if(ok&&_ponDone)_ponDone.again=false;_ponDoneDraw();}),
  see:()=>{const id=_ponDone.id;_ponHide();window.openPODetail(id);},
  tell:()=>_ponTellNow(),
  newsok:(b,S)=>{S.news=[];_ponKeep();_ponDraw();_ponE('form').focus({preventScroll:true});},
  owedok:()=>{_ponOwedNews=[];_ponOwedSay();},
  libsave:()=>{if(_ponDone&&_ponDone.lib&&_ponLayer)_ponLibNow();else _ponSendOwed();}
};
function _ponKeys(e){
  const t=e.target;
  const box=t.closest('[data-tabs],[role=tablist]'),step={ArrowRight:1,ArrowLeft:-1}[e.key];
  if(box&&step){e.preventDefault();const l=[...box.querySelectorAll('button')].filter(x=>!x.disabled),n=l[(l.indexOf(t)+step+l.length)%l.length];n.click();n.focus();return;}
  if(e.key==='Enter'&&t.tagName==='INPUT'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();const l=[..._ponE('form').querySelectorAll('input,select,textarea')].filter(x=>x.offsetParent);const n=l[l.indexOf(t)+1];if(n)n.focus();}
}
document.addEventListener('keydown',e=>{   // one listener for the whole visit; it does nothing on another page
  if(typeof currentPage==='undefined'||currentPage!=='po-create'||!_ponHere())return;
  if(_ponLayer){if(e.key==='Escape')_ponHide();return;}
  if(_ponBusy)return;                                                        // it is being saved
  const t=e.target,tag=t.tagName||'';
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){if(_ponS.on){e.preventDefault();_ponSave();}}
  else if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(tag)){e.preventDefault();_ponFind();}
  else if(e.key==='Escape'&&tag!=='SELECT'&&t.type!=='date'){               // one step back: the search, the pick, the list over the form, the form. A drop-down and a calendar close themselves
    if(t.id==='spo-q'&&_spo.q){e.preventDefault();spoFind('');}
    else if(_spo.mode)spoMode('');
    else if(document.getElementById('pon').classList.contains('is-out')){_ponOut(false);_ponFocus('sugs');}
    else if(_ponS.on)_PON_DO.back();
    else if(_spo.q)spoFind('');
  }
});
function _ponMark(l,shake){   // l: lines of ponCheck, said at their places
  if(_ponKit){l.forEach(([k,m])=>{_ponKit.errs[k]=m;});_ponKit.draw();return;}
  l.forEach(([k,m])=>{const w=_ponE('w-'+k);w.classList.add('is-error');if(shake)_ponReplay(w,'wb-shake');_ponE('e-'+k).textContent=m;});
}
function _ponCalm(){if(_ponKit){_ponKit.errs={};return;}_PON_PLACES.forEach(k=>{_ponE('w-'+k).classList.remove('is-error','wb-shake');_ponE('e-'+k).textContent='';});}
/* Look for a PO that somebody else made of this product meanwhile, then save. */
async function _ponTry(S,F){
  if(!S.edit||S.code!==S.editCode){
    let l;try{l=await _ponPosOf(F.code);}catch(e){console.warn('[new po] other POs:',e&&e.message);return{ok:false,error:'It could not be checked if somebody else made a PO for this product. Nothing was saved. Check your connection and press the button again.'};}
    const by=p=>p.createdBy===session.name?'you':p.createdBy||'someone',v=ponUnseen(l,S,F);l.forEach(p=>{if(ponDraft(p)||v.includes(p))_ponHold(p);});
    const o=((_ponF()||F).others||F.others).filter(p=>!S.okay.includes(p.id)&&powSample(p)===(S.type==='sample')),u=[...o,...v.filter(p=>!o.some(x=>x.id===p.id))];   // a PO under another name is asked about also when it was shown: it may be the same product
    if(o.length)return{ids:u.map(p=>p.id),ask:[`${o[0].id} is under this code with another name: ${o[0].name||'no name'}. Make another?`,`It has ${_ponNum(o[0].qty)} pieces and is ${_ponWord(o[0])}. It may be the same product.${u.length>1?' There is also '+u.slice(1).map(p=>p.id).join(', ')+'.':''}`,'Make another']};
    if(u.length)return{ids:u.map(p=>p.id),ask:[`${u[0].id} was made for this product by ${by(u[0])}. Make another?`,`It has ${_ponNum(u[0].qty)} pieces and is ${_ponWord(u[0])}.${u.length>1?' There is also '+u.slice(1).map(p=>`${p.id} by ${by(p)}`).join(', ')+'.':''}`,'Make another']};
  }
  return S.edit?ponSaveEdit(S,F):ponCreate(S,F);
}
/* While a PO is being saved the form is locked, and says so. The menu of the app still works. */
function _ponLockForm(){
  const R=document.getElementById('pon');if(!R)return;if(_ponKit){_ponKit.lock();return;}
  const at=document.activeElement;if(_ponBusy&&R.contains(at)&&at.id)_ponAt=at.id;
  R.querySelectorAll('.pon-head,.pon-body').forEach(e=>{e.inert=_ponBusy;});R.classList.toggle('is-saving',_ponBusy);_ponE('busy').textContent=_ponBusy?'Saving the PO. The form is locked until the answer is here.':'';
  if(!_ponBusy&&_ponAt){const e=document.getElementById(_ponAt);_ponAt='';if(e)e.focus({preventScroll:true});}
}
let _ponAt='';
/* The button. What was in the form at the press is saved. The form stays as it was typed until the save is confirmed. */
async function _ponSave(){
  if(_ponBusy||!_ponHere())return;
  const S=_ponS,F=_ponF(),bad=ponCheck(S,F,_poPktDay());_ponMsg('');
  if(bad.length){
    _ponMark(bad,true);_ponGo(bad[0]);return;
  }
  const sell=F&&S.type!=='sample'?_ponSellNow(F.code,F):null,big=ponBig(S,sell&&sell.use?sell.use.qty:0);if(big){_ponAskIt(...big,()=>{S.big=_ponNum(S.total);_ponSave();});return;}
  if(_ponUp.pics.n||_ponUp.chart.n){_ponMsg('A picture is still uploading. Wait a moment, then press the button again.');return;}
  if(_ponOff()){_ponMsg('No connection. Nothing was saved. Your form is kept: press the button again when you are online.');return;}
  const it=_ponIt(),give=it&&{id:'',code:it.code,name:it.name,want:ponLib(S,F),theirs:[],sample:S.type==='sample'};
  _ponBusy=S.dirty=true;_ponKeep();_ponLockForm();let r;
  try{r=await _ponWait(_ponE('save'),_ponTry(ponFrozen(S),F));}
  catch(e){console.warn('[new po]',e);r={ok:false,error:'It could not be saved. Your form is kept. '+(e&&e.message||'')};}
  finally{_ponBusy=false;if(_ponHere())_ponLockForm();}
  if(r.ask){if(_ponS===S&&_ponHere()){_ponDraw();_ponAskIt(...r.ask,()=>{S.okay=[...S.okay,...r.ids];_ponKeep();_ponSave();});}return;}
  if(!r.ok){
    if(_ponS!==S||!_ponHere()){showToast(r.error,true);if(_ponS!==S)return;}
    if(r.code==='half'){const n=ponFromPO(Object.assign({fbKey:r.id},r.po));Object.assign(S,{made:true,edit:r.id,ver:n.ver,editCode:n.editCode,own:n.own});}
    if(r.code==='other')S.clash=ponClash(r.po);
    if(r.code==='moved'&&r.po.poStatus!=='cancelled'&&!S.made){S.made=true;S.owe.push(_ponOwe(r.po,F,null,['Raees','Mustafa','Kashif']));_ponSendOwed();}   // the first try told nobody
    if(r.code==='moved')_ponHold(Object.assign({},r.po,{fbKey:r.id}));
    _ponKeep();if(!_ponHere())return;
    _ponDraw();_ponMsg(r.error,r.code==='moved'?r.id:'');return;
  }
  if(r.none&&!S.made&&!(give&&Object.keys(give.want).length)){_ponSay(`Nothing is changed, so there is no new version. ${r.id} is still version ${r.ver}.`);return;}
  const ed=S.edit&&!S.made?r:null,po=r.po;if(_ponS===S){_spo.gone=!ed;_ponWipe();}
  if(!r.none)try{logActivity(ed?'PO edited':'PO created',`${po.id} — ${ed?ed.list.join(', ')||'no change':po.name+' ('+po.qty+' pcs) — draft'}`);
    const m=po.embellishment;if(m.required&&m.recipeStatus!=='locked')logActivity(m.recipeStatus==='missing'?'Recipe Missing':'Recipe Needs Lock',`${po.id} — ${po.code}: ${m.recipeStatus==='missing'?'Recipe required before PP approval.':'Recipe exists but not locked by Ammar.'}`);}catch(e){}
  _ponDone={id:po.id,po,ed,again:!!ed&&ed.printed&&ed.list.length>0,left:ponTell(po,F,ed),fail:[],busy:false};
  if(_ponDone.left.length){_ponS.owe.push(_ponDone.owe=_ponOwe(po,F,ed,_ponDone.left.map(j=>j[0])));_ponKeep();}   // kept until each one is told, also when the tab is closed now
  if(give&&(give.mark=!give.sample&&_ponMayOk(it,give.want),give.mark||Object.keys(give.want).length)){give.id=po.id;_ponS.owe.push(_ponDone.lib={lib:give});_ponKeep();}   // the PO is safe; its details go to the library now, and wait here when that fails
  if(_ponHere()){_ponDraw();spoLoad();_ponDoneDraw();_ponShow('done');}else showToast(po.id+(ed?' is changed.':' is saved as a draft.'));
  _ponTellNow();if(_ponDone.lib)_ponLibNow();
}
/* One owed write to the library. It always ends: with '' in why when it is done, else with the reason, and then it is kept. */
async function _ponLibGo(o){
  o.busy=true;_ponDoneDraw();
  try{o.why=await _ponLibSave(o.lib);}catch(e){console.warn('[new po] library:',e);o.why='It could not be saved.';}finally{o.busy=false;}
  _ponOweDone(o,o.why?['x']:[]);
}
async function _ponLibNow(){   // the library, after the PO. It never touches the PO
  const D=_ponDone,L=D&&D.lib;if(!L||L.busy)return;
  await _ponLibGo(L);
  _ponDoneDraw();if(_ponHere()){_ponDraw();spoPaint();}
  if(L.why&&!(_ponHere()&&_ponLayer))showToast(`${D.id} is saved, but its details are not in the Product Library yet.`,true);
}
let _ponOwedNews=[];                                                         // what a later try found: somebody else's value stayed
/* Details of a saved PO that did not reach the library: said above the list, with a button. */
function ponOwedNow(){
  const l=_ponS.on?[]:_ponS.owe.filter(o=>o.lib&&o.why&&!o.busy),n=_ponS.on?[]:_ponOwedNews;
  return{news:n.join(' '),lib:l.map(o=>`${o.lib.id} is saved, but its ${_ponAnd(Object.keys(o.lib.want).map(_ponLibWord))||'approval'} did not reach the Product Library. ${o.why}`).join(' ')};
}
function _ponOwedSay(){
  if(_spo.kit){if(!_ponS.on)_spo.kit.draw();return;}                         // the new look has it in its own list
  const O=ponOwedNow();
  _ponPut('owed',(O.news?`<p class="wb-note warn pon-rest"><span>${_ponEsc(O.news)}</span> <button type="button" class="wb-btn wb-press" id="pon-owedok" data-do="owedok">Close</button></p>`:'')+(O.lib?`<p class="wb-note warn pon-rest"><span>${_ponEsc(O.lib)}</span> <button type="button" class="wb-btn wb-press" data-do="libsave">Try again</button></p>`:''));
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
  for(const o of _ponS.owe.filter(x=>!_ponDone||_ponDone.owe!==x&&(_ponDone.lib!==x||x.why))){
    if(o.lib){if(o.busy)continue;await _ponLibGo(o);if(!o.why){const t=ponTheirs(o.lib);if(t)_ponOwedNews.push(`${o.lib.name}: ${t}`);showToast(t||`The details of ${o.lib.name} are in the Product Library now.`,!!t);}if(_ponHere())_ponOwedSay();continue;}
    let left=o.left;
    try{
      if(_ponOff())throw new Error('no connection');
      const p=await _ponLive(o.po.id);
      if(!p||p.poStatus==='cancelled'||p.sheetVersion!==o.po.sheetVersion)left=[];      // changed again since: the later change told them
      else for(const j of ponTell(p,{trims:o.trims},o.was?{was:o.was,list:o.list,printed:o.printed}:null))if(left.includes(j[0])){await j[2]();left=left.filter(x=>x!==j[0]);}
      left=[];
    }catch(e){console.warn('[new po] owed notice:',e&&e.message);}
    _ponOweDone(o,left);
  }
}
/* The saved PO in words: {h, told, again, fail: who could not be told, lib: {busy, why, text, theirs} or null}. */
function _ponDoneSay(D){
  const n=[D.ed?'':'Kashif can start cutting from it.'],sent=D.sent||[],B=D.lib,G=B&&B.lib,had=G&&(G.said=G.said||ponLibSay(G.want).concat(Object.keys(G.want).length));
  if(sent.includes('Raees'))n.push(D.ed?'Raees is told what changed.':'Raees is told.');if(sent.includes('Mustafa'))n.push('Mustafa is told about TU.');if(sent.includes('Kashif'))n.push(D.ed?'Kashif is told to use the new sheet.':'Kashif is told.');if(D.busy&&D.left.length)n.push('Telling the others.');
  return{h:D.ed&&D.ed.none?`${D.id} is not changed`:D.ed?`${D.id} is now version ${D.po.sheetVersion}`:`${D.id} saved as draft`,told:n.filter(Boolean).join(' '),again:!!D.again,fail:D.fail.map(j=>j[1]).join(' and '),
    lib:!B?null:{busy:!!B.busy,why:B.why||'',text:G.done?[had[2]>G.theirs.length&&!G.theirs.length&&had[0]&&'added '+had[0],!G.theirs.length&&had[1]&&'changed '+had[1],G.theirs.length&&had[2]>G.theirs.length&&'the other details are saved',G.ok&&'the product is approved'].filter(Boolean).join('; '):'',done:!!G.done,theirs:ponTheirs(G)}};
}
function _ponDoneDraw(){
  const D=_ponDone;if(!D||!_ponHere())return;if(_ponKit){_ponKit.draw();return;}
  const X=_ponDoneSay(D),L=X.lib,E=_ponEsc;_ponE('dh').textContent=X.h;
  const lib=!L?'':L.busy?'<p>Saving the details to the Product Library.</p>':L.why?`<p class="wb-note bad">The PO is saved, but its details are not in the Product Library yet. ${E(L.why)} They are kept here. <button type="button" class="wb-link" id="pon-libs" data-do="libsave">Try again</button></p>`
    :(L.done?`<p>Product Library: ${E(L.text)}.</p>`:'')+(L.theirs?`<p class="wb-note warn">${E(L.theirs)}</p>`:'');
  _ponPut('dn',lib+(X.told?`<p>${E(X.told)}</p>`:'')+(X.again?'<p class="wb-note warn"><b>Print the sheet again.</b> The one on paper is an older version.</p>':'')
    +(X.fail?`<p class="wb-note bad">The PO is saved, but ${E(X.fail)} could not be told. <button type="button" class="wb-link" data-do="tell">Try again</button></p>`:''));
}

/* ── the new look (ui-kit, screen 'NewPO') ──
   Off for everyone: kitEnabled('NewPO'), js/kit-mount.js. The form is then a kit screen; everything above stays as it is: what is typed goes through _ponType, every press through _ponPress, the save
   through _ponSave. What draws the old form (_ponDraw, _ponLight, _ponMsg, _ponShow ...) hands over to _ponKit here, which makes one plain object for the screen (_ponKitVm).
   The list of suggestions is a kit screen of its own (the end of js/po-suggest.js): the whole page before a product is picked, and a panel that slides in beside the form. When the kit does not load, today's form comes back with what was typed. */
let _ponKit=null,_ponKitNow=null,_ponKitFell=false;                          // Kit: set while the page on the screen is the kit's. Now: the mounted screen, kept when the page is drawn again. Fell: today's form for the rest of this visit
const _ponKitWant=()=>!_ponKitFell&&typeof kitEnabled==='function'&&kitEnabled('NewPO');
function _ponKitDrop(){spoKitDrop();if(_ponKitNow){clearTimeout(_ponKitNow.t);kitUnmount(_ponKitNow.host);}_ponKit=_ponKitNow=null;_ponKitFell=false;}
function _ponKitPlace(E){   // into the page that was just drawn. A screen that is there already moves over with its boxes as they are
  if(_ponKitNow){E.append(_ponKitNow.host);return _ponKitNow;}
  const K=_ponKitNow=_ponKitMake();E.append(K.host);
  kitMount(K.host,'NewPO',{store:{get:()=>K.snap,subscribe:f=>{K.subs.add(f);return()=>K.subs.delete(f);}},actions:K.actions},()=>{_ponKitDrop();_ponKitFell=true;if(_ponHere())renderPage('po-create');},'NewPO');
  return K;
}
function _ponKitMake(){
  const K={host:document.createElement('div'),subs:new Set(),snap:{view:'list',lay:'',waits:{}},errs:{},msg:null,ask:null,toast:null,waits:{},round:{pics:0,chart:0},at:'',back:null,t:0};
  const focus=e=>{const b=e&&(e.matches('button,input,textarea,a,[tabindex]')?e:e.querySelector('button,input:not([type=file]),textarea,a'));if(b)b.focus({preventScroll:true});return b;};
  K.host.innerHTML='<p class="pon-wait">Opening the form.</p>';
  K.draw=()=>{if(!_ponHere())return;K.snap=_ponKitVm(K);K.subs.forEach(f=>f());};
  /* The screen draws a moment after the store changes, so a focus waits for it. place: what comes into sight, box: what takes the focus */
  K.go=(place,box)=>{setTimeout(()=>{
    const e=box&&focus(box==='prod'?_ponE('form'):_ponE({pic:'up-pics',chart:'up-chart',sizes:'w-sizes',season:'w-season'}[box]||box)),w=place&&(_ponE(place==='msg'?place:'w-'+place)||e);if(w)w.scrollIntoView({block:'nearest'});
  },0);};
  K.say=t=>{clearTimeout(K.t);K.toast=t;K.t=setTimeout(()=>{K.toast=null;K.draw();},3500);K.draw();};
  K.show=k=>{_ponHide();const a=document.activeElement;if(!a||!a.closest('[role=dialog],[role=alertdialog]'))K.back=a&&a!==document.body?a:null;_ponLayer={id:'pon-'+k};K.draw();};
  K.hide=()=>{
    if(!_ponLayer)return;_ponLayer=null;if(_ponPdf){URL.revokeObjectURL(_ponPdf);_ponPdf='';}K.draw();
    const b=K.back;setTimeout(()=>{const a=document.activeElement;if(!_ponLayer&&(!a||a===document.body||a.closest('[role=dialog],[role=alertdialog]')))focus(b&&(b.isConnected?b:document.getElementById(b.id))||document.getElementById(K.at));},0);
  };
  K.wait=async(b,work)=>{const k=typeof b==='string'?b:'save';K.waits[k]=true;K.draw();try{return await work;}finally{delete K.waits[k];K.draw();}};
  K.lock=()=>{
    const a=document.activeElement;if(_ponBusy&&K.host.contains(a)&&a.id)K.at=a.id;K.draw();
    if(!_ponBusy&&K.at){const k=K.at;setTimeout(()=>{if(!_ponLayer&&document.activeElement===document.body)focus(document.getElementById(k));},0);}
  };
  K.actions={
    press:d=>{if(d.do!=='sugs'&&d.do!=='swap'&&document.getElementById('pon').classList.contains('is-out'))_ponOut(false);_ponPress(d,d.do);},
    type:(d,v)=>_ponType(d,v),
    files:(k,l)=>{const p=_ponUpload(k,l),next=()=>{K.round[k]++;K.draw();};next();p.then(next);},   // the drop area is empty again: what is kept, and what failed, stands beside it
    hide:()=>setTimeout(_ponHide,0)                                          // after the key that closed it: the page's own Escape must still see that a dialog was open
  };
  return K;
}
function _ponKitVm(K){
  const S=_ponS,F=_ponF(),lay=_ponLayer?_ponLayer.id.slice(4):'',base={view:S.on?'form':'list',lay,ask:K.ask,done:_ponDone?_ponDoneSay(_ponDone):null,pdf:_ponPdf,toast:K.toast,waits:Object.assign({},K.waits),busy:_ponBusy};
  if(!S.on)return base;
  const D=_plibD||{P:{}},it=_ponIt(),smp=S.type==='sample',lock=ponLocked(S),no=ponCheck(S,F,_poPktDay()),bad=no.map(x=>x[0]),pic=(u,w)=>_plibImg(u,w)||'';
  Object.keys(K.errs).forEach(k=>{const x=no.find(y=>y[0]===k);if(x)K.errs[k]=x[1];else delete K.errs[k];});
  const sell=F&&!smp?_ponSellNow(F.code,F):null,soft=F?_ponSoft(S,F):[],need=(k,t)=>({k,t:t||_PON_NEED[k]}),[len,lines]=ponNoteLen(S);
  const lib=F?_ponLibTell(F):{asks:[],text:''},chg=lib.asks.filter(q=>q.change).map(q=>{const say=x=>q.f==='sizeChart'&&x===q.nw?'the new picture':_ponVal(q.f,x);return{k:q.k,label:_PON_CHG[q.k][1],had:say(q.had),now:say(q.nw),go:q.go};});
  const only=k=>{const q=lib.asks.find(x=>x.k===k);return{show:q?!q.change:!!(S.only[k]&&it),on:!!S.only[k]};},chips=(f,x,n)=>_ponChipsOf(F,f,x,n).map(o=>({v:String([].concat(o.v)[0]),t:o.t,s:o.s||'',dot:o.dot||'',on:!!o.on}));
  const box=(k,v,l)=>({v,from:F?ponFrom(S,F,k):'',only:only(k),chips:l}),dye=!!S.work.dye;
  return Object.assign(base,{
    key:S.tryId+S.code,look:typeof qaCanLook==='function'&&qaCanLook(),out:document.getElementById('pon').classList.contains('is-out'),has:!!F,sample:smp,errs:Object.assign({},K.errs),msg:K.msg,
    title:_ponTitle(),sub:S.edit?`Version ${S.ver} now`:S.from&&S.from.rank?`From suggestion #${S.from.rank}`:'Gets its number when saved',save:S.edit?'Save changes':'Create draft',clear:S.edit?'Leave it as it was':'Clear',
    rail:PON_NEXT.map(([t,...need],i)=>{const off=need.length>0&&!need.some(k=>S.work[k]);return{t:i===2&&!off?ponJobs(S,F).map((j,x)=>{const y=PON_WORK.find(w=>w[0]===j.kind)[1];return x?y.toLowerCase():y;}).join(', '):t,off};}),
    news:S.news.join(' '),clash:_ponKitClash(S,F),
    warns:[...ponWarn(F),..._ponKeepBad?[['This device cannot keep what you type. Save before you leave the page.']]:[]].map(([t,id,go])=>({t,po:id||'',go:go||''})),oldies:F&&F.oldies.length?`Old style PO still moving: ${F.oldies.map(p=>p.id).join(', ')}. Not counted.`:'',
    prod:F?{name:F.name,code:F.code,img:pic(F.imgs[0],400),gone:_ponOwn()&&!!D.art&&!it,swap:!!S.edit}:null,noProd:F?'':D.P.art&&D.P.art.err&&!D.art?'failed':!D.art?'loading':'pick',
    sell:_ponKitSell(S,F,sell),rec:_ponKitRec(F),
    tab:_ponTab,tabs:[['qty','Quantity'],['fab','Fabric and work'],['det','Product details']].map(([k,t])=>{const n=F?bad.filter(b=>_ponTabOf(b)===k).length:0;return{k,t,need:n,n:n+soft.filter(b=>_ponTabOf(b)===k).length};}),
    type:S.type,reason:S.reason,over:S.over,prio:S.prio,lock,why:smp?'Samples are always Urgent':lock?'Always Urgent for overselling':'',
    qty:_ponKitQty(S,F,sell),
    fab:{fab:box('fab',S.fab,chips('fabricTypes',S.fab,4)),col:Object.assign(box('col',S.colour,chips('colour',dye?'-':S.colour,6)),dye?{from:'',only:{show:false,on:false}}:{}),fin:dye?box('col',S.fin,chips('colour',S.fin,6)):null,roll:S.roll,fab2:S.fab2,colour2:S.colour2,fabs:D.art?_plibModel().fabs:[],
      work:PON_WORK.map(([k,t])=>({k,t,on:S.work[k]===true})),none:S.none,workFrom:F?ponFrom(S,F,'work'):'',workOnly:only('work'),order:ponJobs(S,F).map(j=>({k:j.kind,t:PON_WORK.find(w=>w[0]===j.kind)[1]}))},
    det:F?_ponKitDet(S,F,it,K,pic):null,
    due:S.due,notes:S.notes,noteLen:`${len} of ${PON_NOTE}${lines>PON_NOTE_LINES?', '+lines+' lines':''}`,noteBad:len>PON_NOTE||lines>PON_NOTE_LINES,
    need:F?bad.map(k=>need(k)):[],good:F?soft.filter(k=>!bad.includes(k)).map(k=>need(k,k==='notes'?'Notes':'')):[],chg,lib:lib.text
  });
}
function _ponKitClash(S,F){
  const C=S.clash;if(!C)return null;
  const p=C.po,on=PON_SZ.filter(z=>_ponNum(S.sizes[z])||_ponNum(p.sizes[z])),row=(t,z,n)=>({t,n:[...on.map(k=>_ponNum(z[k])),n]});
  return{by:C.by,ver:C.ver,id:p.id,sizes:on,rows:[row('You typed',S.sizes,_ponNum(S.total)),row('Version '+C.ver,p.sizes,_ponNum(p.qty))],more:F?ponChanges(p,ponFields(S,F,{})).filter(t=>!/^((quantity|XS|S|M|L|XL|2XL) \d|layers |in one layer )/.test(t)).join(', '):''};
}
const ponFresh=()=>{const X=_ponFresh,t=ponStockAt();return t||X.run?{at:t?t[1]:'',run:!!X.run,old:!!t&&powOld(t[0],Date.now()),say:X.say||'',bad:!!X.bad}:null;};   // ponFreshHtml as data
function _ponKitSell(S,F,v){
  if(!F)return{note:'Pick a product to see how it is selling.'};
  if(!v)return{note:'A sample is not counted against sales.'};
  return{head:v.head,cls:v.cls,say:v.say,again:!!v.again,season:!!v.link&&F.gaps.some(g=>g.k==='season'),dl:v.dl||null,rows:v.rows||[],fresh:v.dl?ponFresh():null};
}
function _ponKitRec(F){
  const r=F&&ponRecipe(F.last);if(!r)return{note:!F?'Pick a product to see its last PO.':F.first===null?'The PO list did not load.':'First PO for this product. It starts learning from here.'};
  return{head:`${r.id}, ${r.qty} pieces${r.days?`, ${r.days} ${r.days===1?'day':'days'} from start to QC`:''}`,sizes:PON_SZ.filter(z=>_ponNum(r.sizes[z])).map(z=>z+' '+r.sizes[z]).join(', ')||'No sizes on it',work:r.fab+(r.work?', '+r.work:''),slow:r.slow?`Slowest: ${r.slow[0]}, ${r.slow[1]} days`:'',wait:!(r.done&&r.days)};
}
function _ponKitQty(S,F,v){
  const lay=_ponSum(S.ratio),l=_ponNum(S.layers),t=_ponNum(S.total),on=PON_SZ.filter(z=>!F||F.sizes.on.includes(z)||_ponNum(S.sizes[z])),L=F&&F.last,f=v&&v.use&&v.use.fit,dr=F&&F.open.find(p=>_ponWord(p)==='a draft'),use=!dr&&v&&v.use;
  const gone=F?ponNoSize(S,F):[],cap=ponCapped(S,F),sug=S.type==='sample'?{t:'Samples have no suggested quantity'}:!F?{t:'Pick a product for a suggestion'}
    :dr?{t:`${dr.id}, a draft of ${dr.createdBy||'someone'}, has ${_ponNum(dr.qty)} pieces already.`,po:dr.fbKey||dr.id}
    :cap?{use:use?use.qty:0,test:PON_TEST,t:`${PON_CAP} at most ${S.reason==='new_drop'?'on a new drop':F.first?'on a first PO':'until the PO list is here'}`}
    :use?{use:use.qty,t:powFitSay(use.fit).join('. ')+`.${use.small?` Fewer than ${STK.minPO} counted: small for a PO.`:''}`}:{t:v&&v.dl?v.make>0?'No suggestion for this product':'Enough for now, nothing to add':_ponSellR.wait?'The suggestion is loading':'No suggestion'};
  return{total:_ponWhole(S.typed)?S.total||S.typed:S.typed,some:!!(S.typed||S.total),layers:S.layers,said:ponSaid(S),sug,
    sizes:on.map(z=>({z,r:S.ratio[z]||'',n:_ponNum(S.sizes[z]),want:f&&f.want&&f.want[z]?Math.round(f.want[z]):0,est:!!f&&f.est.includes(z),last:_ponNum(L&&L.sizes&&L.sizes[z])})),wants:!!(f&&f.want),last:!!L,
    gone:gone.length?{t:`No ${_ponAnd(gone)} in this PO.`,add:gone}:null,lay,max:POW_LAYER,left:S.loose?'No ratio yet':lay?`${lay} of ${POW_LAYER} in one layer`:`Up to ${POW_LAYER} pieces in one layer`,calc:l&&lay?`${l} ${l===1?'layer':'layers'} × ${lay} = `:'',pieces:`${t.toLocaleString('en-US')} ${t===1?'piece':'pieces'}`,
    note:!F?'':[F.sizes.other.length?`It also comes in ${F.sizes.other.join(', ')}. The cutting screen takes XS to 2XL only, so not on this PO.`:'',!F.sizes.known?'The library has no sizes for this product, so all six are shown.':''].filter(Boolean).join(' ')};
}
function _ponKitDet(S,F,it,K,pic){
  const c=F.chart,made=S.mades||F.made||[],seas=_ponSeas(),all=_plibSeasons(),up=k=>{const U=_ponUp[k];return{n:U.n,round:K.round[k],say:U.say,bad:U.bad.map(f=>f.name).join(', ')};};
  return{own:F.imgs.filter(u=>!S.pics.includes(u)).slice(0,3).map(u=>pic(u,200)),pics:S.pics.map(u=>pic(u,200)),upPics:up('pics'),upChart:up('chart'),
    chart:c?{img:c.img?pic(c.img,200):'',mine:!!S.chart,n:c.rows.length,some:c.rows.slice(0,3).map(r=>r.m).filter(Boolean).join(', ')+(c.rows.length>3?' and more':'')}:null,
    like:it&&!made.length?_plibPicks('sizes',it,_plibView(it)).map(o=>({v:o.v.join('|'),t:o.t,s:o.s||''})):[],sizes:_PLIB_MADE.filter(z=>PON_SZ.includes(z)||made.includes(z)&&z!=='One size').map(z=>({z,on:made.includes(z)})),
    seasons:all.map(s=>({id:s.id,t:s.name,on:seas.includes(s.id)})),allYear:seas.length===all.length,
    trims:_ponTrimsSay(F),href:it?_plibHref('p',it.id):'',note:S.type==='sample'?'A sample changes nothing in the Product Library, but a missing picture is added.':''};
}

/* Print the A4 sheet of a draft, from the PO as the server has it now, and note it on the PO (never on a PO of the old form). true when the PDF was made. */
async function ponPrint(key){
  let po=null;const no=t=>{showToast(t,true);return false;};
  try{if(_ponOff())throw new Error('no connection');po=await _ponLive(key);}catch(e){return no('No connection. The sheet is only printed from the newest version of the PO, so nothing was printed.');}
  if(!po)return no('This PO is not there any more.');
  _ponHold(po);
  const at=poFlowState(po,{passes:[]}).state;
  if(at==='live')return no(`${po.id} is live already, so this sheet is not used any more. Print the PO from its own page.`);
  if(at==='cancelled')return no(`${po.id} is cancelled.`);
  if(!ponOldToCut(po)&&(!ponOwns(po)||!['draft','in_progress'].includes(at)))return no('This sheet is only for a PO that is not cut yet.');
  const mk=await poPrintReadMark(po);
  try{if(await window.printDocument({type:'po-draft',filename:po.id+(ponOwns(po)?'-v'+po.sheetVersion:'')+'.pdf',data:await ponSheetNow(po,{now:Date.now(),by:session.name,bars:_bscBars(po.id),mark:mk.mark,markOk:mk.ok})})===false)return false;}   // no PDF was made, and the print engine said why: not a print
  catch(e){showToast('The sheet could not be made. '+(e&&e.message||''),true);return false;}
  if(!ponOwns(po))return true;
  const bad=await poPrintRecord(Object.assign(po,{fbKey:po.fbKey||po.id}),'draft');
  if(bad)showToast('The sheet was made, but the print could not be noted: '+bad,true);
  return true;
}
/* The notes that were added after cutting started. */
const ponAddedHtml=po=>(po.addNotes||[]).map(n=>`<div class="pon-added" style="margin-top:8px;font-size:14px"><b>${_ponEsc(n.byName)}, ${new Date(n.at).toLocaleString('en-GB',{timeZone:'Asia/Karachi',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}:</b> ${_ponEsc(n.text)}</div>`).join('');
/* What the form saved, on the PO page. Nothing for a PO of the old form. */
function ponLine(po){
  if(!ponOwns(po))return'';
  const w=_ponWorkText(po.jobs||[],po.work).join(', '),l=[PON_PRIO[po.priority]||'Normal',po.poType==='sample'?'Sample':PON_REASON[po.reason]||'Production',po.oversell?'For overselling':'',po.layers?`${_ponRatioOf(po)} in one layer, ${po.layers} layers`:'',(po.finishedColour?'Fabric colour '+po.colour+', finished '+po.finishedColour:'Colour '+po.colour),_ponTwo(po)?'Second fabric '+_ponTwo(po):'','Extra work '+(w||'none'),po.dueDate?'Due '+po.dueDate.split('-').reverse().join('/'):'',po.sampleRoll?'Fabric '+po.sampleRoll:'','Sheet version '+po.sheetVersion];
  return`<div class="card"><div class="card-title">Order details</div><div style="font-size:14px">${l.filter(Boolean).map(_ponEsc).join(' · ')}</div>${ponAddedHtml(po)}</div>`;
}
/* The buttons on the PO page, in place of the old Edit PO. The person who types the cutting data prints the sheet too. */
function ponButtons(po){
  if(!ponOwns(po)||!poCanCreateNow()&&!poeCanEnter(session.u))return'';
  const own=poCanCreateNow(),s=poFlowState(po,{passes:[]}).state,k=_ponEsc(po.fbKey||po.id);
  return(['draft','in_progress'].includes(s)?`<button class="btn-pdf" onclick="ponPrint('${k}').then(()=>{if(viewingPO==='${k}'&&currentPage==='po-detail')renderDetailPage();})">Print draft sheet</button>`:'')+(own&&ponDraft(po)?`<button class="btn-outline" style="font-size:13px" onclick="ponEdit('${k}')">Change PO</button>`:'')+(ponCanAdd(po)?`<button class="btn-outline" style="font-size:13px" onclick="ponAddNote('${k}')">Add a note</button>`:'');
}

/* po-new.js: New PO, the screen where Afnan, Ammar and Mustafa make a PO, and change one that is still a draft. PC only. Look: css/workbench.css. Prefix: pon.
   Products come only from the Product Library (js/product-library.js); approving uses its own save. The PO is written by poCreateDraft (js/po-flow-create.js), a change by
   ponSaveEdit here. The selling numbers come from stkPlanNow (js/stock-plan-data.js): nothing is counted here. Document fields, dialogs, notices: docs/claude/po-flow.md, "New PO".
   First part: rules without a page (tests/po-new.test.js). Then the writers, the selling numbers, the screen. */
const PON_SZ=['XS','S','M','L','XL','2XL'];                                 // the sizes the cutting screen accepts
const PON_WORK=[['printing','Printing'],['embroidery','Embroidery'],['dye','Garment dye']];
const PON_TEST=[70,100,150];                                                // the first PO of a product is a test run
const PON_CAP=PON_TEST[PON_TEST.length-1],PON_MAX=99999;
const PON_PRIO={urgent:'Urgent',high:'High',normal:'Normal'},PON_REASON={restock:'Restock',new_drop:'New drop'};
const PON_NEXT=[['New PO'],['Cutting bundles'],['Printing, embroidery','printing','embroidery'],['Rebundle and check','printing','embroidery'],['Stitching'],['Garment dye labels','dye'],['QC'],['Warehouse']];

/* ── rules, no page ── */
const _ponNum=v=>/^\d+$/.test(String(v==null?'':v).trim())?Number(v):0;     // a box holds digits only; anything else is not a number
const _ponSum=z=>PON_SZ.reduce((n,k)=>n+_ponNum(z&&z[k]),0);
const _ponNew=()=>'pon-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
function ponBlank(id){   // one form. tryId is made when the form starts: it says which PO came from it, also when the answer was lost
  return{v:1,tryId:id||_ponNew(),tried:[],code:'',last:'',q:'',type:'production',reason:'restock',over:'',total:'',sizes:{},prio:'normal',was:'',fab:'',colour:'',roll:'',work:{},none:false,due:'',notes:'',
    sug:null,from:null,edit:'',ver:0,dirty:false};
}
const ponLocked=S=>S.type==='sample'||S.over==='yes';
function ponSet(S,k,v){   // a choice that changes other things
  S[k]=v;
  if(k==='type')S.over=v==='sample'?'':S.over;
  if(ponLocked(S)){if(S.prio!=='urgent')S.was=S.prio;S.prio='urgent';}else if(S.was){S.prio=S.was;S.was='';}
  return S;
}
function ponSizesOf(made){   // the boxes for a product, and its other sizes, which cannot be on a PO
  const l=Array.isArray(made)?made:[];
  return{on:l.length?PON_SZ.filter(z=>l.includes(z)):[...PON_SZ],other:l.filter(z=>!PON_SZ.includes(z)),known:l.length>0};
}
function ponRatio(z){const l=PON_SZ.map(k=>_ponNum(z[k])),m=Math.min(...l.filter(Boolean));return isFinite(m)?l.map(n=>n?Math.round(n/m):0).join(':'):'';}
/* What the form needs to know about one product. it: a row of the library's list. o: {pos: the POs were read, now, not: the PO that is being changed}. */
function ponFacts(it,o){
  const a=it.a||{},mine=it.mine.filter(p=>(p.fbKey||p.id)!==o.not),old=p=>p.flow!==2,done=p=>porStageOf(p)==='completed'||p.poStatus==='complete';
  const seen=p=>Math.max(0,...[p.ts,p.createdAt,p.editedAt,p.releasedAt,p.cutAt,...Object.values(p.stages||{}).map(s=>s&&s.doneAt)].map(x=>porMs(x)||0));
  const from=mine[0],has=from&&from.jobCopies?{printing:from.jobCopies.printing,embroidery:from.jobCopies.embroidery,dye:from.jobCopies.washing}:null,unsure=!!(from&&from.embellishment&&from.embellishment.required)&&!(has&&(has.printing||has.embroidery));
  const w=it.work||(has&&!unsure?Object.fromEntries(Object.entries(has).filter(x=>x[1])):null);
  const imgs=[...(a.images||[]),it.img].filter((u,i,l)=>/^https:\/\//.test(u||'')&&l.indexOf(u)===i),c=a.sizeChart;
  return{code:it.code,name:it.name,colour:it.colour||it.name.split('|')[1]&&it.name.split('|')[1].trim()||'',imgs,retired:it.ret,approved:plibApproved(a),fabs:a.fabricTypes||[],fab:(a.fabricTypes||[])[0]||it.po.fab||'',
    sizes:ponSizesOf(it.made),work:w,workFrom:it.work?'library':w?from.id:'',chart:c&&((c.rows||[]).length||c.img)?{img:c.img||'',rows:(c.rows||[]).filter(r=>r.m||Object.keys(r.v||{}).length)}:null,
    trims:it.ok.trims,first:o.pos?!mine.length:null,last:from||null,
    open:mine.filter(p=>!old(p)&&!done(p)),oldies:mine.filter(p=>old(p)&&!done(p)&&o.now-seen(p)<30*864e5)};
}
/* Why this product cannot be on a PO, or ''. */
function ponHold(F){
  return F.retired?'This product is retired. Set it back to "In use" in the Product Library first.':!F.imgs.length?'Add a picture in the Product Library first.':!F.fab?'Add the fabric type in the Product Library first.'
    :!F.approved?'This product is not approved yet. Check its details and approve it.':'';
}
function ponPick(S,F){   // a product was chosen: its details come in, an earlier product's quantity goes out
  if(S.last&&S.last!==F.code)Object.assign(S,{total:'',sizes:{}});
  Object.assign(S,{code:F.code,last:F.code,q:F.name+', '+F.code,fab:F.fab,colour:F.colour,work:{},none:false,reason:F.first?'new_drop':'restock',sug:null,from:null});
  if(F.work){PON_WORK.forEach(([k])=>{if(F.work[k])S.work[k]=true;});S.none=!Object.keys(S.work).length;}
  return S;
}
const ponCapped=(S,F)=>S.type==='production'&&(S.reason==='new_drop'||!!F&&F.first===true);
const _ponQtyBad=(t,s)=>!t?'Enter the total quantity.':s<t?`Sizes add up to ${s}. Place ${t-s} more to reach ${t}.`:s>t?`Sizes add up to ${s}. Take off ${s-t} to reach ${t}.`:'';
/* What is still wrong: [place, words, box to go to]. The first one is where the person is taken. */
function ponCheck(S,F){
  const out=[],add=(...x)=>out.push(x),t=_ponNum(S.total),s=_ponSum(S.sizes),bad=!/^\d*$/.test(String(S.total))||PON_SZ.some(z=>!/^\d*$/.test(String(S.sizes[z]==null?'':S.sizes[z])));
  if(!F)add('prod','Pick a product from the list.','prod');
  else if(!(S.edit&&S.code===S.editCode)&&ponHold(F))add('prod',ponHold(F),'prod');
  if(F&&!F.sizes.on.length)add('qty',`This product comes only in ${F.sizes.other.join(', ')}. The cutting screen takes XS to 2XL, so it cannot be on a PO.`,'prod');
  else if(bad)add('qty','Use whole numbers only.','total');
  else if(_ponQtyBad(t,s))add('qty',_ponQtyBad(t,s),t?'size':'total');
  else if(F&&PON_SZ.some(z=>_ponNum(S.sizes[z])&&!F.sizes.on.includes(z)))add('qty',`Size ${PON_SZ.filter(z=>_ponNum(S.sizes[z])&&!F.sizes.on.includes(z)).join(', ')} is not made for this product.`,'size');
  else if(ponCapped(S,F)&&t>PON_CAP)add('qty',S.reason==='new_drop'?`A new drop stops at ${PON_CAP}. Lower the total.`:`The first PO of a product stops at ${PON_CAP}. Lower the total.`,'total');
  if(S.type==='production'&&S.over!=='yes'&&S.over!=='no')add('over','Choose Yes or No.','over');
  if(!S.fab.trim())add('fab','Choose the fabric type.','fab');
  if(!S.colour.trim())add('col','Enter the fabric colour.','col');
  if(!S.none&&!PON_WORK.some(([k])=>S.work[k]))add('work','Tick the extra work, or "No vendor".','work');
  return out;
}
function ponLeft(S){const t=_ponNum(S.total),l=t-_ponSum(S.sizes);return!t?'Enter the total first':l>0?l+' left to place':l<0?-l+' too many':'Sizes match the total';}
/* Warnings: they are said and stop nothing. */
function ponWarn(F){
  const w=[];if(!F)return w;
  if(!F.chart)w.push(['No size chart in the library. The sheet prints without measures.']);
  if(F.trims===false)w.push(['No trims list in the library. The store is told to add it.']);
  F.open.forEach(p=>w.push([`${p.id} is already open: ${_ponWord(p)}, ${_ponNum(p.qty)} pieces.`,p.fbKey||p.id]));
  if(F.first===null)w.push(['The PO list did not load, so earlier POs are not known.']);
  return w;
}
const _ponWord=p=>{const s=poFlowState(p,{passes:[]}).state;return s==='draft'?'a draft':s==='in_progress'?'cutting has started':'in production';};
/* The fields this form writes, on a new PO and on a change. Everything about the product is a copy: a later change in the library does not reach the PO. */
function ponFields(S,F,x){
  const sizes=Object.fromEntries(PON_SZ.map(z=>[z,_ponNum(S.sizes[z])])),smp=S.type==='sample',w=Object.fromEntries(PON_WORK.map(([k])=>[k,S.work[k]===true]));
  return{name:F.name,code:F.code,qty:_ponNum(S.total),sizes,ratio:ponRatio(sizes),fabric:S.fab.trim(),colour:S.colour.trim(),imgFront:F.imgs[0]||'',imgBack:F.imgs[1]||'',
    jobCopies:{embroidery:w.embroidery,printing:w.printing,washing:w.dye},embellishment:x&&x.emb||{required:false},work:w,notes:S.notes.trim().slice(0,2000),
    poType:S.type,reason:smp?'':S.reason,oversell:!smp&&S.over==='yes',priority:smp||S.over==='yes'?'urgent':S.prio,dueDate:S.due||'',sampleRoll:smp?S.roll.trim().slice(0,120):'',
    sizeChart:F.chart?{img:F.chart.img||'',rows:F.chart.rows.map(r=>({m:r.m,v:Object.fromEntries(Object.entries(r.v||{}).filter(([z])=>PON_SZ.includes(z)))}))}:null,
    suggestion:smp||S.reason!=='restock'?null:x&&x.sug||S.sug||null};
}
/* The embellishment part of a PO, in the shape the printing jobs read (js/embellishments.js): needed when printing or embroidery is ticked. Garment dye alone is not. */
function ponEmb(w,F,r,rate){
  if(!w.printing&&!w.embroidery)return{required:false};
  const o={required:true,recipeId:null,articleCode:F.code,articleName:F.name,recipeStatus:'missing',recipeRequiredBefore:'pp_approval'};
  if(!r)return Object.assign(o,{rateMasterPreview:rate?{complexityTier:rate.complexityTier,ratePerPiece:rate.ratePerPiece}:null});
  Object.assign(o,{recipeId:r._id,articleName:r.articleName||F.name,recipeStatus:'draft'});
  const p=r.printing||{};
  return r.status!=='locked'?o:Object.assign(o,{recipeStatus:'locked',processType:(p.processTypes||[])[0]||'',complexityTier:p.complexityTier||1,ratePerPiece:p.ratePerPiece||0});
}
const _ponStr=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x);
const ponSame=(po,f)=>Object.keys(f).every(k=>k==='suggestion'||k==='embellishment'||_ponStr(po[k])===_ponStr(f[k]));
const ponOwns=po=>!!po&&po.flow===2&&po.sheetVersion>0;                    // made by this form
const ponDraft=po=>ponOwns(po)&&po.poStatus==='reserved'&&!po.currentStage&&!po.cutEntry&&!po.entryStartedAt&&!po.cutAt;
const PON_STARTED='Cutting has started, so the quantity is fixed.',PON_OTHER='Someone else changed this PO first. Open it again to see the new version.';
function ponFromPO(po){   // a draft PO back in the form
  const s=ponBlank();
  return Object.assign(s,{code:po.code,last:po.code,editCode:po.code,q:po.name+', '+po.code,type:po.poType==='sample'?'sample':'production',reason:po.reason||'restock',over:po.poType==='sample'?'':po.oversell?'yes':'no',total:String(po.qty),
    sizes:Object.fromEntries(PON_SZ.filter(z=>po.sizes&&po.sizes[z]).map(z=>[z,String(po.sizes[z])])),prio:PON_PRIO[po.priority]?po.priority:'normal',fab:po.fabric||'',colour:po.colour||'',roll:po.sampleRoll||'',
    work:Object.fromEntries(PON_WORK.filter(([k])=>po.work&&po.work[k]).map(([k])=>[k,true])),none:!PON_WORK.some(([k])=>po.work&&po.work[k]),due:po.dueDate||'',notes:po.notes||'',sug:po.suggestion||null,edit:po.fbKey||po.id,ver:po.sheetVersion});
}
function ponChanges(was,f){   // in words, for the people who are told and for the log
  const out=[],w=x=>PON_WORK.filter(([k])=>x&&x[k]).map(k=>k[1].toLowerCase()).join(' and ')||'none';
  if(was.code!==f.code)out.push(`product ${was.code} to ${f.code}`);
  if(was.qty!==f.qty)out.push(`quantity ${was.qty} to ${f.qty}`);
  PON_SZ.forEach(z=>{const a=_ponNum(was.sizes&&was.sizes[z]),b=f.sizes[z];if(a!==b)out.push(`${z} ${a} to ${b}`);});
  [['fabric','fabric'],['colour','colour'],['priority','priority'],['dueDate','due date'],['poType','PO type'],['reason','reason'],['sampleRoll','fabric roll']].forEach(([k,n])=>{if((was[k]||'')!==(f[k]||''))out.push(`${n} ${was[k]||'empty'} to ${f[k]||'empty'}`);});
  if(!!was.oversell!==f.oversell)out.push(f.oversell?'now for overselling':'no longer for overselling');
  if(_ponStr(was.work)!==_ponStr(f.work))out.push(`extra work ${w(was.work)} to ${w(f.work)}`);
  if((was.notes||'')!==f.notes)out.push('notes');
  return out;
}
/* The last PO in a few words. Days and the slowest step only when that PO is finished and its times are known. */
function ponRecipe(p){
  if(!p)return null;
  const j=p.jobCopies||{},w=[['printing','printing'],['embroidery','embroidery'],['washing','garment dye']].filter(([k])=>j[k]).map(k=>k[1]).join(', '),st=p.stages||{};
  const at=[['the start',porMs(p.releasedAt)],...[['cutting','Cutting'],['bundling','Bundling'],['stitching','Stitching'],['printing','Printing'],['washing','Garment dye'],['qc','QC']].map(([k,n])=>[n,porMs(st[k]&&st[k].doneAt)])].filter(x=>x[1]);
  let days=null,slow=null;
  if(porStageOf(p)==='completed'&&at.length>1&&at[0][0]==='the start'){
    at.sort((a,b)=>a[1]-b[1]);days=Math.max(1,Math.round((at[at.length-1][1]-at[0][1])/864e5));
    at.slice(1).forEach((x,i)=>{const d=(x[1]-at[i][1])/864e5;if(!slow||d>slow[1])slow=[x[0],d];});
  }
  return{id:p.id,qty:_ponNum(p.qty),sizes:p.sizes||{},fab:p.fabric||'',work:w,days,slow:slow&&slow[1]>=1?[slow[0],Math.round(slow[1])]:null,done:porStageOf(p)==='completed'};
}
/* The selling panel in words, from one item of the plan. Nothing is counted here; null stays "Not known". */
function ponSell(R,code,open){   // open: the open POs of the product (ponFacts), null when the POs did not load
  const NO='No selling numbers yet';
  if(R.st!=='ok')return{cls:'',head:R.wait?'Reading the selling numbers':NO,say:[R.why],again:!!R.again};
  const P=R.plan,k=P.by.has(code)?code:code.replace(/-[TB]$/,''),it=P.by.get(k),m=P.missing.find(x=>x.code===k),n=x=>x==null?'Not known':Math.round(x).toLocaleString('en-US'),pc=x=>x==null?'Not known':n(x)+(x===1?' piece':' pieces');
  if(!it||it.make==null)return{cls:'',head:NO,say:[(it&&it.why0||m&&m.why||'It is not in the stock list from Shopify')+'.',...m&&m.why==='No season yet'?['Set its season in the Product Library.']:[]],link:!!m&&m.why==='No season yet'};
  const d=it.days,mk=it.making,z=it.sizes.filter(x=>!x.off),out=z.filter(x=>x.q!=null&&x.q<=0),low=z.filter(x=>x.lasts!=null&&x.lasts<mk.days).sort((a,b)=>a.lasts-b.lasts)[0],day=x=>Math.round(x)+(Math.round(x)===1?' day':' days');
  const dr=(open||[]).filter(p=>poFlowState(p,{passes:[]}).state==='draft'),v={cls:'green',head:'Nothing to make now',say:[],item:it,make:it.make};
  if(!d.live)Object.assign(v,{cls:it.make>0?'amber':'green',head:'Out of season now',say:[`Its season starts in ${day(d.wait)}.`]});
  else if(it.stock===0)Object.assign(v,{cls:'red',head:'Sold out now',say:[`New pieces need ${day(mk.days)}.`]});
  else if(out.length)Object.assign(v,{cls:'red',head:(out.length>1?'Sizes ':'Size ')+out.map(x=>x.z).join(', ')+(out.length>1?' are':' is')+' empty',say:[`New pieces need ${day(mk.days)}.`]});
  else if(low)Object.assign(v,{cls:'red',head:`Size ${low.z} ends in ${day(low.lasts)}`,say:[`New pieces need ${day(mk.days)}, so it runs out first.`]});
  else if(it.make>0)Object.assign(v,{cls:'amber',head:'Make it soon',say:[`Every size lasts longer than the ${day(mk.days)} it takes to make.`]});
  if(it.estimate)v.say.push('The pace is an estimate from the same season last year.');
  v.dl=[['Selling',it.pace==null?'Not known':(Math.round(it.pace*10)/10).toFixed(1)+' a day'],['Stock',pc(it.stock)],['Already on order',it.p.pos===null?'Not known':it.onOrder>0?pc(it.onOrder):'None'],['Open drafts',!open?'Not known':dr.length?pc(dr.reduce((t,p)=>t+_ponNum(p.qty),0)):'None'],['Making time',day(mk.days)+(mk.sure?'':', not sure')],
    ['Suggested',it.ignored?'Ignored in Inventory Intel':!it.made?'Not made here':it.make>0?pc(it.make):'None']];
  v.rows=z.map(x=>[x.z,x.q==null?'?':String(x.q),x.q!=null&&x.q<=0?'Out':x.lasts!=null?String(Math.round(x.lasts)):x.pace===0?'No sale':'?']);
  v.day=P.state.stock;v.old=(it.p.oldPos||[]).length;
  if(it.made&&!it.ignored&&it.make>0)v.use={qty:it.make,date:P.today,sizes:Object.fromEntries(it.sizes.filter(x=>x.make>0).map(x=>[x.z,x.make])),small:!it.isPO};
  return v;
}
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
async function _ponArticle(tx,code){   // the saved record, now: the copy on this device can be old
  const s=await tx.get(doc(db,'articles',code)),a=s.exists()?s.data():null;
  if(!plibApproved(a))throw _ponStop('This product is not approved any more. Look at it in the Product Library. Nothing was saved.');
  if(a.active===false)throw _ponStop('This product is retired now. Nothing was saved.');
}
async function _ponExtra(S,F){   // the printing recipe, and the pattern marks other screens read. A pattern that cannot be read stops nothing
  const w=S.work;let r=null;
  if(w.printing||w.embroidery){
    if(!printingDataLoaded)try{await loadPrintingData();}catch(e){console.warn('[new po] recipes:',e&&e.message);}
    const is=(a,b)=>String(a||'').toLowerCase()===String(b||'').toLowerCase();
    r=allRecipes.find(x=>is(x.articleCode,F.code))||allRecipes.find(x=>x.articleName&&is(x.articleName,F.name))||null;
  }
  let ptn={};if(typeof window.ptnPoFieldsFor==='function')try{ptn=await window.ptnPoFieldsFor(F.code)||{};}catch(e){ptn={};}
  const v=_ponSellNow(F.code);
  return{emb:ponEmb(w,F,r,_lookupRate(F.code)),ptn,sug:v&&v.use?{qty:v.use.qty,date:v.use.date}:null};
}
/* Make the PO. Pressed again after a lost answer it finds the PO of the first try (S.tried, S.tryId) instead of making a second one; what was typed after that try is saved as a change. */
async function ponCreate(S,F){
  const x=await _ponExtra(S,F),f=ponFields(S,F,x),known=['name','code','qty','sizes','ratio','fabric','notes','imgFront','imgBack','jobCopies','embellishment'],input={extra:Object.assign({},x.ptn,{sheetVersion:1,tryId:S.tryId})};
  Object.keys(f).forEach(k=>{(known.includes(k)?input:input.extra)[k]=f[k];});
  if(S.from)input.extra.suggestedFrom=S.from;
  const r=await poCreateDraft(input,{tried:S.tried,onTry:id=>{if(!S.tried.includes(id))S.tried.push(id);_ponKeep();},check:tx=>_ponArticle(tx,F.code)});
  if(!r.ok||!r.again||ponSame(r.po,f))return r;
  const e=await ponSaveEdit(S,F,{id:r.id,ver:r.po.sheetVersion});
  return e.ok?Object.assign({},r,{po:e.po}):{ok:false,code:'half',id:r.id,ver:r.po.sheetVersion,error:`${r.id} was already saved by your first try. What you changed after that is not on it. ${e.error}`};
}
/* Save a change of a draft. One transaction: refused when cutting has started or when somebody saved a newer version. */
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
      if(was.sheetVersion!==ver&&was.editTry!==S.tryId)throw _ponStop(PON_OTHER);
      if(was.editTry===S.tryId&&ponSame(was,f)){out={was,po:was,list:[]};return;}         // the answer of the first try was lost: it is saved
      if(was.code!==f.code)await _ponArticle(tx,f.code);
      const now=Date.now(),ch=Object.assign({},f,was.code!==f.code?Object.assign({patternId:'',patternCode:'',patternHook:''},x.ptn):{},{sheetVersion:was.sheetVersion+1,editTry:S.tryId,editedBy:session.name,editedAt:new Date(now).toISOString()});
      const list=ponChanges(was,f),h=phBuildHistoryRow({type:'po_edited',from:'version '+was.sheetVersion,to:'version '+ch.sheetVersion,data:{changes:list.join(', ').slice(0,900)}},{u:session.u,name:session.name,now});
      if(h.error)throw new Error(h.error);
      tx.update(ref,ch);tx.set(doc(db,'pos',key,'history',h.id),h.data);
      out={was,po:Object.assign({},was,ch),list};
    });
    const held=allPOs.find(p=>(p.fbKey||p.id)===key);if(held)Object.assign(held,out.po);
    return Object.assign({ok:true,id:out.po.id,ver:out.po.sheetVersion,printed:(out.po.printLog||[]).some(l=>l.stage==='draft')},out);
  }catch(e){
    if(e&&e.say)return{ok:false,error:e.say};
    console.warn('[new po] change:',e);
    return{ok:false,error:e&&e.code==='permission-denied'?'The app did not allow this change. Nothing was saved. Cutting may have started.':'The answer did not come back, so it is not known if the change was saved. Check your connection and press Save changes again: it is not saved twice. Your form is kept.'};
  }
}
/* Who is told. Each one is [who, words when it failed, work]. One that fails never touches the PO; pressed again, the same bell is written again, not a second one. */
function ponTell(po,F,ed){
  const L=[],url='#library/p/'+encodeURIComponent(po.code)+'/trims',v=ed?'-v'+po.sheetVersion:'';
  const bell=(to,kind,title,message,actionUrl,hot)=>{const id=['pon',po.id,kind].join('-')+v;return setDoc(doc(db,'hrm_notifications',id),{id,type:'po_new',source:'po_new',title,message,forUser:to,forRole:'',relatedTo:po.id,createdAt:Date.now(),readBy:[],priority:hot?'high':'normal',actionRequired:true,actionUrl});};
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
  return L;
}

/* ── the selling numbers ── */
let _ponSellRun=null,_ponSellR={st:'load',wait:true,why:'The stock and the sales are loading.'},_ponSeeded=null;
/* Loads what the selling panel needs, once: the library copy, then Inventory Intel's own load (from its device copy when there is one), the POs this page holds, the stock history.
   Draws nothing and never rejects. Gives {st:'ok',plan}, or {st, why, again} when there are no numbers. Inventory Intel's own screen does the check for newer numbers. */
function ponSellLoad(){
  if(_ponSellRun)return _ponSellRun;
  _ponSellRun=(async()=>{
    const no=(st,why,again)=>({st,why,again:!!again});
    if(!stkpCan())return no('no','These numbers are for the three who plan production.');
    await stkLibrary();
    if(!_siLoaded)await loadShopifyData();
    if(!_siLoaded)return no('fail',_siLoadError?'The stock and the sales could not be loaded.':'There is no copy of the stock and the sales on this device, and no connection.',true);
    if(_plibPosOk()&&(_ponSeeded!==allPOs)){_ponSeeded=allPOs;siPoSeed(allPOs);}
    let r=null;
    for(let i=0;i<6;i++){
      r=_stkpState();
      if(r.st==='ask'){await stkLibrary();await new Promise(f=>setTimeout(f,0));}
      else if(r.st==='hist')await(_siHistPromise||_siAxEnsureHistory());
      else break;
    }
    return r.st==='ok'?{st:'ok',plan:r.plan}:r.st==='nostock'?no('nostock',"Today's stock count from Shopify is not here yet."):r.st==='nolib'?no('nolib','The Product Library is not on this device yet.',true)
      :r.st==='few'?no('few',`Only ${r.plan.state.sizeDays} of the last ${STK.inStock} days have a stock count by size, and ${STKD_KNOWN} are needed.`):r.st==='broken'?no('broken','The count could not be made.',true):no('histerr','The stock history could not be read.',true);
  })().catch(e=>{console.warn('[new po] selling numbers:',e&&e.message);return{st:'fail',why:'The stock and the sales could not be loaded.',again:true};}).then(r=>{_ponSellR=r;_ponSellRun=null;return r;});
  return _ponSellRun;
}
const _ponSellNow=(code,F)=>code?ponSell(_ponSellR,code,F&&F.first!==null?F.open:null):null;

/* ── the form on this device ── */
let _ponS=null,_ponOf='',_ponBusy=false,_ponKeepBad=false,_ponHits=[],_ponAt=0,_ponDone=null,_ponToastT=0,_ponAsk=null,_ponLayer=null,_ponBack=null,_ponPdf='';
const _ponKey=()=>'groovy-pon:'+session.u;
function _ponState(){   // what was typed, also after a refresh. Each person has their own
  if(_ponS&&_ponOf===_ponKey())return _ponS;
  _ponOf=_ponKey();_ponS=null;
  try{const s=JSON.parse(localStorage.getItem(_ponOf));if(s&&s.v===1&&s.tryId)_ponS=Object.assign(ponBlank(s.tryId),s);}catch(e){}
  return _ponS=_ponS||ponBlank();
}
function _ponKeep(){try{localStorage.setItem(_ponKey(),JSON.stringify(_ponS));_ponKeepBad=false;}catch(e){_ponKeepBad=true;}}
function _ponWipe(){_ponS=ponBlank();try{localStorage.removeItem(_ponKey());}catch(e){}}
const _ponIt=()=>{const S=_ponState();return S.code&&_plibD&&(_plibD.art||_plibD.shop)?_plibModel().by.get(S.code)||null:null;};
const _ponF=()=>{const it=_ponIt();return it?ponFacts(it,{pos:_plibPosOk(),now:Date.now(),not:_ponS.edit}):null;};
const _ponPool=()=>_plibD&&(_plibD.art||_plibD.shop)?_plibModel().items.filter(i=>i.code&&!i.ret&&!_plibCap(i)&&i.group!==_PLIB_OLD&&i.group!=='Not a garment'):[];

/* ── the screen ── */
const _ponE=k=>document.getElementById('pon-'+k),_ponEsc=s=>_plibEsc(s);
const _ponTabs=(k,label,opts,req)=>`<span class="wb-lab" id="pon-l-${k}">${label}</span><div class="wb-tabs" id="pon-${k}" data-tabs="${k}" style="--n:${opts.length}" role="radiogroup"${req?' aria-required="true"':''} aria-labelledby="pon-l-${k}"><span class="wb-pill" hidden></span>${opts.map(([v,t])=>`<button type="button" role="radio" data-v="${v}">${t}</button>`).join('')}</div>`;
const _ponErr=k=>`<p class="wb-err" id="pon-e-${k}" role="alert"></p>`;
let _ponWas={};
function renderPOCreate(){   // what renderPage puts on the page; ponStart fills it
  _ponWas=_ponHere()?{f:(document.activeElement||{}).id||'',lay:_ponLayer?_ponLayer.id:''}:{};   // the page can be drawn again while someone types (the PO list arrived)
  if(!session.canPO||!poCanCreateNow())return'<div class="empty">Not authorized to create POs.</div>';
  if(!poFlowIsPc())return`<div class="page-head"><div class="page-title">New production order</div><div class="page-sub">Read only on this device</div></div>
  <div class="card" id="po-create-pc-note"><div class="card-title">Creating a PO needs a computer</div><div style="font-size:14px;line-height:1.5">A new PO is made on a PC. Open Groovy Ops on a computer to make one. Nothing can be saved from this screen on a phone or tablet.</div></div>`;
  return`<div class="wb" id="pon"><div class="wb-page pon-page">
  <div class="pon-head"><div class="pon-top"><h1 id="pon-h"></h1><span class="wb-mute wb-small" id="pon-sub"></span></div><ol class="pon-rail" id="pon-rail" aria-label="Where this PO goes"></ol></div>
  <div id="pon-msg" role="alert"></div>
  <div class="pon-form" id="pon-form">
  <div class="pon-col">
    <div class="pon-prod"><div class="wb-field wb-pick" id="pon-w-prod"><label class="wb-lab" for="pon-prod">Product</label><input class="wb-in" id="pon-prod" data-k="q" role="combobox" aria-expanded="false" aria-controls="pon-menu" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Name, code or colour"><ul class="wb-menu" id="pon-menu" role="listbox" aria-label="Products"></ul>${_ponErr('prod')}</div>
      <div class="wb-pic" id="pon-pic"></div><div id="pon-what"></div></div>
    <div id="pon-ap"></div>
    <div class="pon-sell" id="pon-sell" aria-live="polite"></div>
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
    <div class="pon-more"><div><label class="wb-lab" for="pon-due">Due date (optional)</label><input class="wb-in" id="pon-due" data-k="due" type="date"></div><div><label class="wb-lab" for="pon-notes">Notes for the floor</label><textarea class="wb-in" id="pon-notes" data-k="notes" maxlength="2000"></textarea></div></div>
    <div id="pon-warn"></div>
    <div class="pon-act"><button type="button" class="wb-btn key wb-press wb-busy" id="pon-save" data-do="save"><span></span></button><button type="button" class="wb-btn wb-press" data-do="look">Preview sheet</button><button type="button" class="wb-btn wb-press" id="pon-clear" data-do="clear"></button>
      <p class="pon-keys wb-mute"><kbd>/</kbd> product <kbd>Enter</kbd> next box <kbd>Ctrl</kbd> <kbd>Enter</kbd> save</p></div>
  </div></div></div>
  <div class="wb-layer" id="pon-done"><div class="wb-modal" role="dialog" aria-modal="true" aria-labelledby="pon-dh"><svg class="wb-tick" viewBox="0 0 52 52" aria-hidden="true"><path pathLength="1" d="M26 3a23 23 0 1 1-.1 0"/><path pathLength="1" d="M15 27l8 8 15-17"/></svg><h2 id="pon-dh"></h2><div class="wb-notes" id="pon-dn" role="status"></div>
    <div class="wb-row"><button type="button" class="wb-btn key wb-press wb-busy" data-do="print" data-first><span>Print sheet</span></button><button type="button" class="wb-btn wb-press" data-do="see">See this PO</button><button type="button" class="wb-btn wb-press" data-do="close">New PO</button></div></div></div>
  <div class="wb-layer" id="pon-ask"><div class="wb-modal" role="dialog" aria-modal="true" aria-labelledby="pon-ah"><h2 id="pon-ah"></h2><p id="pon-at"></p><div class="wb-row"><button type="button" class="wb-btn key wb-press" data-do="close" data-first>Go back</button><button type="button" class="wb-btn wb-press" id="pon-ay" data-do="yes"></button></div></div></div>
  <div class="wb-layer" id="pon-view"><div class="wb-modal wide" role="dialog" aria-modal="true" aria-label="Sheet preview"><div class="wb-row" style="align-items:center"><p>Preview only. Save the PO, then print it.</p><button type="button" class="wb-btn wb-press" data-do="close" data-first style="flex:none">Close</button></div><iframe id="pon-pdf" title="Sheet preview"></iframe></div></div>
  <div class="wb-toast" id="pon-toast" role="status"></div></div>`;
}
/* After renderPage put the form there: fill it, listen on it, and load what it needs. The form can be used at once. */
function ponStart(){
  const R=document.getElementById('pon');if(!R)return;
  _ponLayer=null;_ponState();
  R.addEventListener('input',_ponInput);R.addEventListener('click',_ponClick);R.addEventListener('keydown',_ponKeys);
  const q=_ponE('prod');q.addEventListener('focus',()=>q.select());q.addEventListener('blur',()=>_ponMenu(false));
  _ponE('menu').addEventListener('pointerdown',e=>e.preventDefault());
  _ponDraw();
  const lib=_plibLoad();_ponDraw();lib.then(()=>{_ponWant();_ponDraw();});
  if(_ponWant())_ponDraw();
  if(_ponWas.f&&_ponWas.f.startsWith('pon-')){const e=document.getElementById(_ponWas.f);if(e)e.focus({preventScroll:true});}
  if(_ponWas.lay==='pon-done'){_ponDoneDraw();_ponShow('done');}else if(_ponWas.lay==='pon-ask'&&_ponAsk)_ponAskIt(..._ponAsk);
  _ponSellPaint(ponSellLoad());
}
function _ponSellPaint(p){if(_ponSellR.st!=='ok')_ponSellR={st:'load',wait:true,why:'The stock and the sales are loading. You can fill in the form now.'};_ponSell();p.then(()=>{_ponSell();_ponSug();});}
const _ponHere=()=>currentPage==='po-create'&&!!document.getElementById('pon');
/* A prefill (ponOpen) waits here until the library is there. true: it was put in the form. */
let _ponPre=null;
function _ponWant(){
  const w=_ponPre;if(!w||!_plibD||!(_plibD.art||_plibD.shop))return false;
  if(_plibRun&&!_plibModel().by.has(w.code))return false;                    // the list is still being read
  _ponPre=null;_ponS=ponBlank();_ponS.code=w.code;const F=_ponF();
  if(!F){_ponS.code='';_ponS.q=w.code;_ponSay(`${w.code} is not in the Product Library.`,true);_ponKeep();return true;}
  ponPick(_ponS,F);
  const z=w.sizes||{};Object.assign(_ponS,{sizes:Object.fromEntries(PON_SZ.filter(k=>z[k]>0).map(k=>[k,String(Math.round(z[k]))])),total:w.qty>0?String(Math.round(w.qty)):'',from:w.from||null,sug:w.qty>0?{qty:Math.round(w.qty),date:w.from&&w.from.date||_poPktDay()}:null});
  if(PON_PRIO[w.priority])_ponS.prio=w.priority;
  _ponKeep();return true;
}
/* Open New PO filled in. prefill={code, qty, sizes:{S:10}, priority:'urgent'|'high'|'normal', from:{rank,date}}. An unsaved form is replaced only after a yes. Gives false when this person or device cannot make a PO. */
function ponOpen(prefill){
  if(!poCanCreateNow()||!poFlowIsPc()){showToast(poCanCreateNow()?'Making a PO needs a computer.':'Only Afnan, Ammar and Mustafa create a PO.',true);return false;}
  const w=prefill&&prefill.code?Object.assign({},prefill,{code:String(prefill.code).trim().toUpperCase()}):null,busy=w&&_ponState().dirty;
  if(w&&!busy)_ponPre=w;
  if(!_ponHere())window.showPage('po-create');else if(w&&!busy){_ponWant();_ponDraw();}
  if(busy)_ponSwap(()=>{_ponPre=w;_ponWant();_ponDraw();});
  return true;
}
function _ponSwap(go){   // showPage draws the page a moment later: wait for it
  const f=n=>{if(_ponHere())_ponAskIt('Replace the PO you started?','What you typed in New PO is not saved yet. Opening this one will remove it.','Replace it',go);else if(n)setTimeout(()=>f(n-1),50);};f(40);
}
/* Open a draft of this form to change it. */
async function ponEdit(key){
  if(!poCanCreateNow()||!poFlowIsPc()){showToast(poCanCreateNow()?'Changing a PO needs a computer.':'Only Afnan, Ammar and Mustafa change a PO.',true);return;}
  let po=allPOs.find(p=>(p.fbKey||p.id)===key);
  try{const s=await getDoc(doc(db,'pos',key));if(s.exists()&&!(s.metadata&&s.metadata.fromCache))po=Object.assign({},s.data(),{fbKey:key});}catch(e){}   // the newest version; the save checks it again
  if(!ponDraft(po)){showToast(PON_STARTED,true);return;}
  const S=_ponState(),go=()=>{_ponPre=null;_ponS=ponFromPO(po);_ponKeep();if(_ponHere())_ponDraw();},ask=S.dirty&&S.edit!==key;
  if(S.dirty&&S.edit===key&&S.ver===po.sheetVersion){window.showPage('po-create');return;}   // the same draft, half changed already
  if(!ask)go();
  window.showPage('po-create');
  if(ask)_ponSwap(go);
}

function _ponPut(k,h){const e=_ponE(k);if(e&&e._h!==h){e._h=h;e.innerHTML=h;}}
function _ponDraw(){
  if(!_ponHere())return;
  const S=_ponS,F=_ponF(),smp=S.type==='sample',lock=ponLocked(S),R=document.getElementById('pon');
  _ponE('h').textContent=S.edit?'Change '+S.edit:'New production order';
  _ponE('sub').textContent=S.edit?`Version ${S.ver} now`:S.from&&S.from.rank?`From suggestion #${S.from.rank}`:'The PO number is given when you save.';
  _ponE('save').firstElementChild.textContent=S.edit?'Save changes':'Create draft';_ponE('clear').textContent=S.edit?'Leave it as it was':'Clear';
  _ponPut('rail',PON_NEXT.map(([n,...need],i)=>{const off=need.length&&!need.some(k=>S.work[k]);return`<li${i?'':' aria-current="step"'} class="${off?'off':''}">${n}${off?'<small>not needed</small>':''}</li>`;}).join(''));
  R.querySelectorAll('[data-prod]').forEach(e=>{e.hidden=smp;});R.querySelectorAll('[data-sample]').forEach(e=>{e.hidden=!smp;});
  [['type',S.type],['reason',S.reason],['over',S.over],['prio',S.prio]].forEach(([k,v])=>{
    const b=_ponE(k),l=[...b.querySelectorAll('button')],i=l.findIndex(x=>x.dataset.v===v),p=b.firstElementChild;b.dataset.v=k==='prio'?v:'';p.hidden=i<0;p.style.translate=Math.max(i,0)*100+'%';
    l.forEach((x,j)=>{x.setAttribute('aria-checked',i===j);x.tabIndex=j===Math.max(i,0)?0:-1;x.disabled=k==='prio'&&lock&&x.dataset.v!=='urgent';});
  });
  _ponE('why').textContent=smp?'Samples are always Urgent':lock?'Always Urgent for overselling':'';
  R.querySelectorAll('[data-w]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.w==='none'?S.none:S.work[b.dataset.w]===true));
  _ponE('wn').textContent=!F?'':F.workFrom==='library'?'Filled in from the Product Library.':F.workFrom?`Filled in from ${F.workFrom}. Check it.`:'Not known for this product. Tick what it needs, or "No vendor".';
  const D=_plibD||{P:{}},fabs=[...new Set([...(F?F.fabs:[]),S.fab,...(D.art?_plibModel().fabs:[])])].filter(Boolean);
  _ponPut('fab','<option value="">Choose</option>'+fabs.map(f=>`<option value="${_ponEsc(f)}">${_ponEsc(f)}</option>`).join(''));
  const v=_ponSizes(F);_ponE('zn').textContent=v;
  R.querySelectorAll('[data-k]').forEach(e=>{const x=S[e.dataset.k]||'';if(e.value!==x)e.value=x;});
  R.querySelectorAll('[data-z]').forEach(e=>{const x=S.sizes[e.dataset.z]||'';if(e.value!==x)e.value=x;});
  const img=F&&_plibImg(F.imgs[0],400),err=D.P.art&&D.P.art.err&&!D.art;
  _ponPut('pic',img?`<img src="${_ponEsc(img)}" alt="">`:`<span class="wb-mute">${F?'No picture':'Picture'}</span>`);
  _ponPut('what',F?`<b>${_ponEsc(F.name)}</b>${_ponEsc(F.code)}<br>${F.approved?'<span class="wb-mute">Approved</span>':'<span class="wb-tag">To approve</span>'}`:err?'<p class="wb-err">The products could not be loaded.</p><button type="button" class="wb-link" data-do="lib">Try again</button>':!D.art?'<p class="wb-mute">Loading the Product Library.</p>':'<p class="wb-mute">Pick a product. Its picture, fabric and sizes come from the Product Library.</p>');
  _ponApprove(F);_ponRecipe(F);_ponSell();_ponSug();
  _ponPut('warn',[...ponWarn(F),..._ponKeepBad?[['This device cannot keep what you type. Save before you leave the page.']]:[]].map(([t,id])=>`<p class="wb-note warn" style="margin-bottom:6px">${_ponEsc(t)}${id?` <button type="button" class="wb-link" data-po="${_ponEsc(id)}">See it</button>`:''}</p>`).join('')
    +(F&&F.oldies.length?`<p class="wb-mute wb-small">Old style PO still moving: ${F.oldies.map(p=>_ponEsc(p.id)).join(', ')}. Not counted.</p>`:''));
  _ponLight();
}
function _ponSizes(F){   // the table; a new one only when the sizes, the chart or the last PO differ
  const S=_ponS,on=PON_SZ.filter(z=>!F||F.sizes.on.includes(z)||_ponNum(S.sizes[z])),L=F&&F.last,E=_ponEsc,rows=F&&F.chart?F.chart.rows.slice(0,8):[],row=(h,f)=>`<span class="rh">${E(h)}</span>`+on.map(z=>`<span>${E(f(z))}</span>`).join('');
  _ponE('sizes').style.setProperty('--zn',on.length);_ponE('sizes').hidden=!on.length;
  _ponPut('sizes','<span class="rh h1">Size</span>'+on.map(z=>`<label class="h1" for="pon-z-${z}">${z}</label>`).join('')+'<span class="rh">Quantity</span>'+on.map(z=>`<input id="pon-z-${z}" data-z="${z}" inputmode="numeric" autocomplete="off" placeholder="0">`).join('')
    +(F?row('Last PO',z=>L?String(_ponNum(L.sizes&&L.sizes[z])):'–')+rows.map(r=>row(r.m,z=>r.v&&r.v[z]||'–')).join(''):''));
  if(!F)return'';
  return[F.sizes.other.length?`It also comes in ${F.sizes.other.join(', ')}. The cutting screen takes XS to 2XL only, so not on this PO.`:'',!F.sizes.known?'The library has no sizes for this product, so all six are shown.':'',!F.chart?'No size chart.':!rows.length?'The size chart is a picture. It is printed on the sheet.':F.chart.rows.length>8?'More measures are in the library.':''].filter(Boolean).join(' ');
}
function _ponLight(){   // runs on every key
  const S=_ponS,F=_ponF(),t=_ponNum(S.total),s=_ponSum(S.sizes),bad=ponCheck(S,F).map(x=>x[0]);
  _ponE('sum').textContent=s;_ponE('of').textContent=t;_ponE('left').textContent=ponLeft(S);_ponE('bar').style.setProperty('--v',t?Math.min(1,s/t):0);
  ['prod','qty','over','fab','col','work'].forEach(k=>{const w=_ponE('w-'+k);if(!w.classList.contains('is-error'))return;if(!bad.includes(k)){w.classList.remove('is-error','wb-shake');_ponE('e-'+k).textContent='';}else _ponE('e-'+k).textContent=ponCheck(S,F).find(x=>x[0]===k)[1];});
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
    <p class="wb-mute wb-small">${v.day?'Stock of '+E(v.day.split('-').reverse().join('/'))+'. ':''}Drafts are not counted as on order.</p>`:''));
}
function _ponSug(){
  if(!_ponHere())return;
  const S=_ponS,F=_ponF(),v=F&&_ponSellNow(F.code),mute=t=>`<span class="wb-mute">${t}</span>`,cap=ponCapped(S,F);
  _ponPut('sug',S.type==='sample'?mute('Samples have no suggested quantity'):!F?mute('Pick a product for a suggestion'):cap?'<span>Test run</span>'+PON_TEST.map(n=>`<button type="button" class="wb-press" data-n="${n}">${n}</button>`).join('')+mute(`${PON_CAP} at most on a ${F.first?'first PO':'new drop'}`)
    :v&&v.use?`<button type="button" class="wb-press" data-do="use">Use these ${v.use.qty}</button>${mute(`Suggested today, by size.${v.use.small?` Fewer than ${STK.minPO}: small for a PO.`:''}`)}`:mute(v&&v.dl?v.make>0?'No suggestion for this product':'Enough for now, nothing to add':_ponSellR.wait?'The suggestion is loading':'No suggestion'));
}

/* ── movement, dialogs ── */
const _ponReplay=(e,c)=>{e.classList.remove(c);void e.offsetWidth;e.classList.add(c);};
function _ponSay(t,bad){const e=_ponE('toast');if(!e){showToast(t,!!bad);return;}e.textContent=t;e.classList.add('is-open');clearTimeout(_ponToastT);_ponToastT=setTimeout(()=>e.classList.remove('is-open'),3500);}
function _ponMsg(t){_ponPut('msg',t?`<p class="wb-note bad" style="margin:0 18px 10px">${_ponEsc(t)}</p>`:'');if(t)_ponE('msg').scrollIntoView({block:'nearest'});}
function _ponShow(k){   // the focus goes in, stays in, and comes back
  const e=_ponE(k);if(!e)return;_ponHide();_ponBack=document.activeElement;_ponLayer=e;
  [...e.parentNode.children].forEach(x=>{if(x!==e&&!x.classList.contains('wb-toast'))x.inert=true;});
  e.classList.add('is-open');(e.querySelector('[data-first]')||e.querySelector('button')).focus({preventScroll:true});
}
function _ponHide(){
  const e=_ponLayer;if(!e)return;_ponLayer=null;[...e.parentNode.children].forEach(x=>{x.inert=false;});e.classList.remove('is-open');
  if(_ponPdf){URL.revokeObjectURL(_ponPdf);_ponPdf='';_ponE('pdf').removeAttribute('src');}
  if(_ponBack&&_ponBack.isConnected)_ponBack.focus({preventScroll:true});
}
function _ponAskIt(h,t,yes,go){_ponE('ah').textContent=h;_ponE('at').textContent=t;_ponE('ay').textContent=yes;_ponAsk=[h,t,yes,go];_ponShow('ask');}
async function _ponWait(btn,work){btn.setAttribute('aria-disabled','true');const t=setTimeout(()=>btn.setAttribute('aria-busy','true'),300);try{return await work;}finally{clearTimeout(t);btn.removeAttribute('aria-busy');btn.removeAttribute('aria-disabled');}}

/* ── typing and pressing ── */
function _ponInput(e){
  const t=e.target,d=t.dataset,S=_ponS;if(!d.k&&!d.z)return;
  if(d.z||d.k==='total'){const x=t.value.replace(/\D/g,'').slice(0,5);if(x!==t.value)t.value=x;}
  if(d.z)S.sizes[d.z]=t.value;else S[d.k]=t.value;
  S.dirty=true;
  if(d.k==='q'){const had=S.code;S.code='';S.from=null;_ponAt=0;_ponList();_ponMenu(true);if(had)_ponDraw();}
  _ponLight();_ponKeep();
}
function _ponMenu(open){const m=_ponE('menu'),q=_ponE('prod');m.classList.toggle('is-open',open);q.setAttribute('aria-expanded',open);if(!open)q.removeAttribute('aria-activedescendant');}
function _ponList(){
  const S=_ponS,q=S.code?'':S.q.trim().toLowerCase(),w=q.split(/\s+/).filter(Boolean),best=_plibBest(_ponPool()),E=_ponEsc,D=_plibD||{P:{}};
  _ponHits=best.filter(i=>w.every(x=>i.text.includes(x))).sort((a,b)=>(b.code.toLowerCase()===q)-(a.code.toLowerCase()===q)).slice(0,40);_ponAt=Math.min(_ponAt,Math.max(0,_ponHits.length-1));
  _ponPut('menu',_ponHits.map((i,n)=>{const u=_plibImg(i.img,120);return`<li role="option" id="pon-o${n}" data-i="${n}" aria-selected="${n===_ponAt}"><span class="wb-pic">${u?`<img src="${E(u)}" alt="" loading="lazy">`:''}</span><span>${E(i.name)}<small>${E(i.code)}${i.colour?', '+E(i.colour):''}</small></span>${plibApproved(i.a)?'':'<span class="wb-tag">To approve</span>'}</li>`;}).join('')
    ||`<li class="wb-mute">${D.art?'No product found. Add it in the Product Library.':_plibRun?'Loading the Product Library.':'The products could not be loaded.'}</li>`);
  if(_ponHits.length){_ponE('prod').setAttribute('aria-activedescendant','pon-o'+_ponAt);const o=_ponE('o'+_ponAt);if(o)o.scrollIntoView({block:'nearest'});}
}
function _ponChoose(it){
  const S=_ponS;S.code=it.code;ponPick(S,_ponF());S.dirty=true;_ponMenu(false);_ponMsg('');_ponKeep();_ponDraw();
}
function _ponFill(o,say){Object.assign(_ponS,o,{dirty:true});_ponKeep();_ponDraw();_ponReplay(_ponE('sum'),'wb-num');if(say)_ponSay(say);}
function _ponClick(e){
  const o=e.target.closest('[data-i]');if(o&&_ponHits[o.dataset.i]){_ponChoose(_ponHits[o.dataset.i]);return;}
  if(e.target.id==='pon-prod'){_ponAt=0;_ponList();_ponMenu(true);return;}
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
  clear:(b,S)=>{const go=()=>{_ponWipe();_ponMsg('');_ponDraw();_ponCalm();};if(S.edit){const k=S.edit;_ponWipe();window.openPODetail(k);}else _ponAskIt('Clear this PO?','Everything typed here will be removed.','Clear',go);},
  lib:()=>{_plibLoad('failed').then(_ponDraw);_ponDraw();},
  sell:()=>_ponSellPaint(ponSellLoad()),
  use:(b,S,F)=>{const u=_ponSellNow(S.code).use,on=F.sizes.on,z=Object.fromEntries(on.filter(k=>u.sizes[k]).map(k=>[k,String(u.sizes[k])])),n=_ponSum(z);_ponFill({sizes:z,total:String(n||u.qty),sug:{qty:u.qty,date:u.date}},n&&n<u.qty?`${u.qty-n} of the ${u.qty} are for sizes that are not on this PO.`:'');},
  last:(b,S,F)=>{const L=F.last,j=L.jobCopies,on=F.sizes.on,z=Object.fromEntries(on.filter(k=>_ponNum(L.sizes&&L.sizes[k])).map(k=>[k,String(L.sizes[k])])),w=F.workFrom===L.id||!j?S.work:{...j.printing?{printing:true}:{},...j.embroidery?{embroidery:true}:{},...j.washing?{dye:true}:{}};
    _ponFill({sizes:z,total:String(_ponSum(z)||''),fab:L.fabric||S.fab,colour:L.colour||S.colour,work:w,none:!Object.keys(w).length&&!!(j||S.none)},'Filled from '+L.id+'.');},
  approve:async b=>{const code=_ponS.code,r=await _ponWait(b,plibSave(code,true));if(_ponS.code!==code)return;
    if(r.ok){const F=_ponF(),S=_ponS;if(!S.fab)S.fab=F.fab;if(!S.colour)S.colour=F.colour;if(!S.none&&!Object.keys(S.work).some(k=>S.work[k])&&F.work){ponPick(S,Object.assign({},F,{fab:S.fab,colour:S.colour}));}_ponKeep();_ponDraw();_ponSay('Approved. It is saved on the product.');}
    else{_ponDraw();_ponMsg(r.clash?'Someone changed this product meanwhile. Look at it in the Product Library.':r.err);}},
  look:async(b,S,F)=>{if(!F){_ponSay('Pick a product first.',true);return;}
    try{const po=Object.assign(ponFields(S,F,{}),{id:S.edit||'Not saved',sheetVersion:S.edit?S.ver+1:1}),see=navigator.pdfViewerEnabled!==false,r=await _ponWait(b,window.printDocument({type:'po-draft',filename:'Preview.pdf',data:ponSheet(po,{now:Date.now(),state:'NOT SAVED'}),...see?{deliver:'blob'}:{}}));if(!see){_ponSay('This browser cannot show a PDF, so the preview was downloaded.');return;}_ponShow('view');_ponPdf=URL.createObjectURL(r.blob);_ponE('pdf').src=_ponPdf;}
    catch(e){_ponSay('The preview could not be made. '+(e&&e.message||''),true);}},
  print:b=>_ponWait(b,ponPrint(_ponDone.id)).then(ok=>{if(ok&&_ponDone)_ponDone.again=false;_ponDoneDraw();}),
  see:()=>{const id=_ponDone.id;_ponHide();window.openPODetail(id);},
  tell:()=>_ponTellNow()
};
function _ponKeys(e){
  const t=e.target,S=_ponS;
  if(t.id==='pon-prod'){
    const open=_ponE('menu').classList.contains('is-open');
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(open)_ponAt=(_ponAt+(e.key==='ArrowDown'?1:-1)+_ponHits.length)%(_ponHits.length||1);_ponList();_ponMenu(true);return;}
    if(e.key==='Enter'&&open&&_ponHits[_ponAt]&&!e.ctrlKey){e.preventDefault();_ponChoose(_ponHits[_ponAt]);return;}
    if(e.key==='Escape'&&open){e.stopPropagation();_ponMenu(false);return;}
  }
  const box=t.closest('[data-tabs]'),step={ArrowRight:1,ArrowLeft:-1}[e.key];
  if(box&&step){e.preventDefault();const l=[...box.querySelectorAll('button')].filter(x=>!x.disabled),n=l[(l.indexOf(t)+step+l.length)%l.length];n.click();n.focus();return;}
  if(e.key==='Enter'&&t.tagName==='INPUT'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();const l=[..._ponE('form').querySelectorAll('input,select,textarea')].filter(x=>x.offsetParent);const n=l[l.indexOf(t)+1];if(n)n.focus();}
}
document.addEventListener('keydown',e=>{   // one listener for the whole visit; it does nothing on another page
  if(typeof currentPage==='undefined'||currentPage!=='po-create'||!_ponHere())return;
  if(_ponLayer){if(e.key==='Escape')_ponHide();return;}
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();_ponSave();}
  else if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName||'')){e.preventDefault();_ponE('prod').focus();}
});
function _ponCalm(){['prod','qty','over','fab','col','work'].forEach(k=>{_ponE('w-'+k).classList.remove('is-error','wb-shake');_ponE('e-'+k).textContent='';});}
/* The button. The form stays as it was typed until the save is confirmed. */
async function _ponSave(){
  if(_ponBusy||!_ponHere())return;
  const S=_ponS,F=_ponF(),bad=ponCheck(S,F);_ponMsg('');
  if(bad.length){
    bad.forEach(([k,m])=>{const w=_ponE('w-'+k);w.classList.add('is-error');_ponReplay(w,'wb-shake');_ponE('e-'+k).textContent=m;});
    _ponE('total').classList.toggle('okv',_ponNum(S.total)>0);
    const f=bad[0][2],el=f==='size'?_ponE('z-'+(F?F.sizes.on:PON_SZ).find((z,i,l)=>!_ponNum(S.sizes[z])||i===l.length-1)):f==='over'||f==='work'?_ponE(f).querySelector('button'):_ponE(f);
    if(el)el.focus({preventScroll:true});_ponMenu(false);_ponE('e-'+bad[0][0]).scrollIntoView({block:'nearest'});return;
  }
  if(_ponOff()){_ponMsg('No connection. Nothing was saved. Your form is kept: press the button again when you are online.');return;}
  _ponBusy=true;let r;
  try{r=await _ponWait(_ponE('save'),S.edit?ponSaveEdit(S,F):ponCreate(S,F));}
  catch(e){console.warn('[new po]',e);r={ok:false,error:'It could not be saved. Your form is kept. '+(e&&e.message||'')};}
  finally{_ponBusy=false;}
  if(_ponS!==S){if(r.ok)showToast(r.id+' is saved.');return;}
  if(!r.ok){if(r.code==='half'){S.edit=r.id;S.ver=r.ver;S.editCode='';}_ponKeep();if(_ponHere()){_ponDraw();_ponMsg(r.error);}else showToast(r.error,true);return;}
  const ed=S.edit?r:null,po=r.po;_ponWipe();
  try{logActivity(ed?'PO edited':'PO created',`${po.id} — ${ed?ed.list.join(', ')||'no change':po.name+' ('+po.qty+' pcs) — draft'}`);
    const m=po.embellishment;if(m.required&&m.recipeStatus!=='locked')logActivity(m.recipeStatus==='missing'?'Recipe Missing':'Recipe Needs Lock',`${po.id} — ${po.code}: ${m.recipeStatus==='missing'?'Recipe required before PP approval.':'Recipe exists but not locked by Ammar.'}`);}catch(e){}
  _ponDone={id:po.id,po,ed,again:!!ed&&ed.printed&&ed.list.length>0,left:ponTell(po,F,ed),fail:[],busy:false};
  if(_ponHere()){_ponDraw();_ponDoneDraw();_ponShow('done');}else showToast(po.id+(ed?' is changed.':' is saved as a draft.'));
  _ponTellNow();
}
async function _ponTellNow(){   // the notices, after the PO is safe. What fails is said and can be tried again
  const D=_ponDone;if(!D||D.busy)return;
  D.busy=true;D.fail=[];_ponDoneDraw();
  const res=await Promise.all(D.left.map(async j=>{try{if(_ponOff())throw new Error('no connection');await j[2]();return null;}catch(e){console.warn('[new po] notice:',e&&e.message);return j;}}));
  D.busy=false;D.sent=(D.sent||[]).concat(D.left.filter(j=>!res.includes(j)).map(j=>j[0]));D.left=D.fail=res.filter(Boolean);
  _ponDoneDraw();
  if(D.fail.length&&!(_ponHere()&&_ponLayer))showToast(`${D.id} is saved, but ${D.fail.map(j=>j[1]).join(' and ')} could not be told.`,true);
}
function _ponDoneDraw(){
  const D=_ponDone;if(!D||!_ponHere())return;
  const n=[D.ed?'':'Kashif can start cutting from it.'],sent=D.sent||[];
  _ponE('dh').textContent=D.ed?`${D.id} is now version ${D.po.sheetVersion}`:`${D.id} saved as draft`;
  if(sent.includes('Raees'))n.push(D.ed?'Raees is told what changed.':'Raees is told.');if(sent.includes('Mustafa'))n.push('Mustafa is told about TU.');if(D.busy&&D.left.length)n.push('Telling the others.');
  _ponPut('dn',(n.filter(Boolean).length?`<p>${n.filter(Boolean).map(_ponEsc).join(' ')}</p>`:'')+(D.again?'<p class="wb-note warn"><b>Print the sheet again.</b> The one on paper is an older version.</p>':'')
    +(D.fail.length?`<p class="wb-note bad">The PO is saved, but ${_ponEsc(D.fail.map(j=>j[1]).join(' and '))} could not be told. <button type="button" class="wb-link" data-do="tell">Try again</button></p>`:''));
}
/* Print the A4 sheet of a draft, and note it on the PO. true when the PDF was made. */
async function ponPrint(key){
  const po=allPOs.find(p=>(p.fbKey||p.id)===key);
  if(!ponOwns(po)||!['draft','in_progress'].includes(poFlowState(po,{passes:[]}).state)){showToast('This sheet is only for a PO that is not cut yet.',true);return false;}
  try{await window.printDocument({type:'po-draft',filename:po.id+'-v'+po.sheetVersion+'.pdf',data:ponSheet(po,{now:Date.now(),by:session.name,bars:_bscBars(po.id),state:ponDraft(po)?'DRAFT':'CUTTING'})});}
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

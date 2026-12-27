/* po-work-core.js: the rules of New PO, where POs are planned and made (the form, js/po-new.js; the suggestions, js/po-suggest.js). Pure: no page, no Firebase, no session.
   Apart from the screen on purpose: when it moves to another framework these rules move unchanged. On the page it is a plain script; in node: require('./js/po-work-core.js').
   The rules of the form have the prefix pon; the shared ones and those of the suggestions have pow. docs/claude/po-flow.md, "New PO". */
const _powLib=typeof module!=='undefined'&&module.exports?Object.assign({},require('./por-core.js'),require('./po-flow.js')):null;   // node: the two rule files it stands on. On the page they are loaded already
const _powStage=p=>(_powLib?_powLib.porStageOf:porStageOf)(p),_powMs=x=>(_powLib?_powLib.porMs:porMs)(x),_powFlow=p=>(_powLib?_powLib.poFlowState:poFlowState)(p,{passes:[]}).state;
const PON_SZ=['XS','S','M','L','XL','2XL'];                                 // the sizes the cutting screen accepts
const PON_WORK=[['printing','Printing'],['embroidery','Embroidery'],['dye','Garment dye']];
const PON_TEST=[70,100,150];                                                // the first PO of a product is a test run
const PON_CAP=PON_TEST[PON_TEST.length-1];
const PON_PRIO={urgent:'Urgent',high:'High',normal:'Normal'},PON_REASON={restock:'Restock',new_drop:'New drop'};
const PON_NEXT=[['New PO'],['Cutting bundles'],['Printing, embroidery','printing','embroidery'],['Rebundle and check','printing','embroidery'],['Stitching'],['Garment dye labels','dye'],['QC'],['Warehouse']];

/* ── the form: what is typed, checked and written ── */
const _ponNum=v=>/^\d+$/.test(String(v==null?'':v).trim())?Number(v):0;     // a box holds digits only; anything else is not a number
const _ponSum=z=>PON_SZ.reduce((n,k)=>n+_ponNum(z&&z[k]),0);
const _ponNew=()=>'pon-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
function ponBlank(id){   // one form. tryId is made when the form starts: it says which PO came from it, also when the answer was lost
  return{v:1,tryId:id||_ponNew(),tried:[],code:'',last:'',name:'',type:'production',reason:'restock',over:'',total:'',sizes:{},prio:'normal',was:'',fab:'',colour:'',roll:'',work:{},none:false,due:'',notes:'',
    sug:null,from:null,edit:'',ver:0,dirty:false,on:false,
    before:null,made:false,clash:null,okay:[],owe:[]};
  // on: the form is on the screen; false = the list of suggestions is, and what was typed waits. before: the saved PO before the change that is on its way. made: the PO is saved, but nobody was told. clash: the version somebody else saved. okay: other POs of the product that were accepted. owe: notices of a saved PO that did not go out yet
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
const powSample=p=>!!p&&p.poType==='sample';                               // a sample is never the first or last PO of its product, and never on order
/* What the form needs to know about one product. it: a row of the library's list. o: {pos: the POs were read, now, not: the PO that is being changed}. */
function ponFacts(it,o){
  const a=it.a||{},all=it.mine.filter(p=>(p.fbKey||p.id)!==o.not),mine=all.filter(p=>!powSample(p)),old=p=>p.flow!==2,done=p=>_powStage(p)==='completed'||p.poStatus==='complete';
  const seen=p=>Math.max(0,...[p.ts,p.createdAt,p.editedAt,p.releasedAt,p.cutAt,...Object.values(p.stages||{}).map(s=>s&&s.doneAt)].map(x=>_powMs(x)||0));
  const from=mine[0],has=from&&from.jobCopies?{printing:from.jobCopies.printing,embroidery:from.jobCopies.embroidery,dye:from.jobCopies.washing}:null,unsure=!!(from&&from.embellishment&&from.embellishment.required)&&!(has&&(has.printing||has.embroidery));
  const w=it.work||(has&&!unsure?Object.fromEntries(Object.entries(has).filter(x=>x[1])):null);
  const imgs=[...(a.images||[]),it.img].filter((u,i,l)=>/^https:\/\//.test(u||'')&&l.indexOf(u)===i),c=a.sizeChart;
  return{code:it.code,name:it.name,colour:it.colour||it.name.split('|')[1]&&it.name.split('|')[1].trim()||'',imgs,retired:it.ret,approved:!!a.approved,fabs:a.fabricTypes||[],fab:(a.fabricTypes||[])[0]||it.po.fab||'',
    sizes:ponSizesOf(it.made),work:w,workFrom:it.work?'library':w?from.id:'',chart:c&&((c.rows||[]).length||c.img)?{img:c.img||'',rows:(c.rows||[]).filter(r=>r.m||Object.keys(r.v||{}).length)}:null,
    trims:it.ok.trims,first:o.pos?!mine.length:null,last:from||null,
    open:mine.filter(p=>!old(p)&&!done(p)),samples:all.filter(p=>powSample(p)&&!done(p)),oldies:mine.filter(p=>old(p)&&!done(p)&&o.now-seen(p)<30*864e5)};
}
/* Why this product cannot be on a PO, or ''. */
function ponHold(F){
  return F.retired?'This product is retired. Set it back to "In use" in the Product Library first.':!F.imgs.length?'Add a picture in the Product Library first.':!F.fab?'Add the fabric type in the Product Library first.'
    :!F.approved?'This product is not approved yet. Check its details and approve it.':'';
}
function ponPick(S,F){   // a product was chosen: its details come in, an earlier product's quantity goes out
  if(S.last&&S.last!==F.code)Object.assign(S,{total:'',sizes:{}});
  Object.assign(S,{code:F.code,last:F.code,name:F.name,fab:F.fab,colour:F.colour,work:{},none:false,reason:F.first?'new_drop':'restock',sug:null,from:null});
  if(F.work){PON_WORK.forEach(([k])=>{if(F.work[k])S.work[k]=true;});S.none=!Object.keys(S.work).length;}
  return S;
}
/* The product of a draft that left the library (or a library that did not load): as the PO itself has it. own: ponFromPO. pos: the other POs with this code. */
function ponOwnItem(S,pos){
  const w=S.own;return{code:S.code,name:w.name,a:{approved:true,images:[w.imgFront,w.imgBack],fabricTypes:[w.fabric].filter(Boolean),sizeChart:w.sizeChart},mine:pos,img:'',ret:false,colour:w.colour,po:{},made:w.sizes,work:w.work,ok:{trims:null}};
}
/* A draft keeps the name, pictures and size chart it was made with, and every size that is on it. */
function ponKept(S,F){
  if(!F||!S.edit||!S.own||S.code!==S.editCode)return F;
  const w=S.own,on=PON_SZ.filter(z=>F.sizes.on.includes(z)||w.sizes.includes(z));
  return Object.assign({},F,{name:w.name,imgs:[w.imgFront,w.imgBack],chart:w.sizeChart||F.chart,sizes:Object.assign({},F.sizes,{on})});
}
const ponCapped=(S,F)=>S.type==='production'&&(S.reason==='new_drop'||!!F&&F.first!==false);   // first is null while the PO list is not here: it can be a first PO
const _ponQtyBad=(t,s)=>!t?'Enter the total quantity.':s<t?`Sizes add up to ${s}. Place ${t-s} more to reach ${t}.`:s>t?`Sizes add up to ${s}. Take off ${s-t} to reach ${t}.`:'';
/* What is still wrong: [place, words, box to go to]. The first one is where the person is taken. */
function ponCheck(S,F,today){   // today: the day in Pakistan, YYYY-MM-DD
  const out=[],add=(...x)=>out.push(x),t=_ponNum(S.total),s=_ponSum(S.sizes),bad=!/^\d*$/.test(String(S.total))||PON_SZ.some(z=>!/^\d*$/.test(String(S.sizes[z]==null?'':S.sizes[z])));
  if(!F)add('prod','Pick a product from the list.','prod');
  else if(!(S.edit&&S.code===S.editCode)&&ponHold(F))add('prod',ponHold(F),'prod');
  if(F&&!F.sizes.on.length)add('qty',`This product comes only in ${F.sizes.other.join(', ')}. The cutting screen takes XS to 2XL, so it cannot be on a PO.`,'prod');
  else if(bad)add('qty','Use whole numbers only.','total');
  else if(_ponQtyBad(t,s))add('qty',_ponQtyBad(t,s),t?'size':'total');
  else if(F&&PON_SZ.some(z=>_ponNum(S.sizes[z])&&!F.sizes.on.includes(z)))add('qty',`Size ${PON_SZ.filter(z=>_ponNum(S.sizes[z])&&!F.sizes.on.includes(z)).join(', ')} is not made for this product.`,'size');
  else if(ponCapped(S,F)&&t>PON_CAP)add('qty',F&&F.first===null&&S.reason!=='new_drop'?`The PO list is not loaded, so it is not known if this is the first PO of the product. Until it is, ${PON_CAP} is the most.`:S.reason==='new_drop'?`A new drop stops at ${PON_CAP}. Lower the total.`:`The first PO of a product stops at ${PON_CAP}. Lower the total.`,'total');
  if(S.type==='production'&&S.over!=='yes'&&S.over!=='no')add('over','Choose Yes or No.','over');
  if(!S.fab.trim())add('fab','Choose the fabric type.','fab');
  if(!S.colour.trim())add('col','Enter the fabric colour.','col');
  if(!S.none&&!PON_WORK.some(([k])=>S.work[k]))add('work','Tick the extra work, or "No vendor".','work');
  if(today&&S.due&&S.due<today)add('due','The due date is in the past. Choose a later day, or empty it.','due');
  return out;
}
const ponRest=S=>`${S.edit?`Unfinished change of ${S.edit}`:'Unfinished PO'}: ${S.name||S.code||'no product yet'}, ${_ponNum(S.total)||_ponSum(S.sizes)||'no'} pieces.`;   // what waits, above the list
function ponLeft(S){const t=_ponNum(S.total),l=t-_ponSum(S.sizes);return!t?'Enter the total first':l>0?l+' left to place':l<0?-l+' too many':'Sizes match the total';}
/* Warnings: they are said and stop nothing. */
function ponWarn(F){
  const w=[];if(!F)return w;
  if(!F.chart)w.push(['No size chart in the library. The sheet prints without measures.']);
  if(F.trims===false)w.push(['No trims list in the library. The store is told to add it.']);
  F.open.forEach(p=>w.push([`${p.id} is already open: ${_ponWord(p)}, ${_ponNum(p.qty)} pieces.`,p.fbKey||p.id]));
  (F.samples||[]).forEach(p=>w.push([`${p.id} is an open sample: ${_ponWord(p)}, ${_ponNum(p.qty)} pieces.`,p.fbKey||p.id]));
  if(F.first===null)w.push([`The PO list is not loaded, so earlier POs are not known. The most you can save is ${PON_CAP}.`,'','pos']);
  return w;
}
const _ponWord=p=>{const s=_powFlow(p);return s==='draft'?'a draft':s==='in_progress'?'cutting has started':'in production';};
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
  const only=w.embroidery&&!w.printing?'embroidery':'',o=Object.assign({required:true,recipeId:null,articleCode:F.code,articleName:F.name,recipeStatus:'missing',recipeRequiredBefore:'pp_approval'},only?{processType:only}:{});   // without it the job would start as a rubber print
  if(!r)return Object.assign(o,{rateMasterPreview:rate?{complexityTier:rate.complexityTier,ratePerPiece:rate.ratePerPiece}:null});
  Object.assign(o,{recipeId:r._id,articleName:r.articleName||F.name,recipeStatus:'draft'});
  const p=r.printing||{},t=p.processTypes||[],fits=!only||t.includes('embroidery');   // the rate of a print is not the rate of an embroidery
  return r.status!=='locked'?o:Object.assign(o,{recipeStatus:'locked',processType:only||t.find(x=>w.embroidery||x!=='embroidery')||'',complexityTier:fits&&p.complexityTier||1,ratePerPiece:fits&&p.ratePerPiece||0});
}
const _ponStr=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x);
const ponSame=(po,f)=>Object.keys(f).every(k=>k==='suggestion'||k==='embellishment'||_ponStr(po[k])===_ponStr(f[k]));
const ponOwns=po=>!!po&&po.flow===2&&po.sheetVersion>0;                    // made by this form
const ponDraft=po=>ponOwns(po)&&po.poStatus==='reserved'&&!po.currentStage&&!po.cutEntry&&!po.entryStartedAt&&!po.cutAt;
const PON_STARTED='Cutting has started, so the quantity is fixed.',PON_OTHER='Someone else changed this PO first. Nothing was saved.';
function ponFromPO(po){   // a draft PO back in the form
  const s=ponBlank();
  return Object.assign(s,{code:po.code,last:po.code,editCode:po.code,name:po.name,type:po.poType==='sample'?'sample':'production',reason:po.reason||'restock',over:po.poType==='sample'?'':po.oversell?'yes':'no',total:String(po.qty),
    sizes:Object.fromEntries(PON_SZ.filter(z=>po.sizes&&po.sizes[z]).map(z=>[z,String(po.sizes[z])])),prio:PON_PRIO[po.priority]?po.priority:'normal',fab:po.fabric||'',colour:po.colour||'',roll:po.sampleRoll||'',
    work:Object.fromEntries(PON_WORK.filter(([k])=>po.work&&po.work[k]).map(([k])=>[k,true])),none:!PON_WORK.some(([k])=>po.work&&po.work[k]),due:po.dueDate||'',notes:po.notes||'',sug:po.suggestion||null,edit:po.fbKey||po.id,ver:po.sheetVersion,
    own:{name:po.name,imgFront:po.imgFront||'',imgBack:po.imgBack||'',sizeChart:po.sizeChart||null,fabric:po.fabric||'',colour:po.colour||'',work:Object.fromEntries(PON_WORK.filter(([k])=>po.work&&po.work[k]).map(([k])=>[k,true])),sizes:PON_SZ.filter(z=>po.sizes&&po.sizes[z])}});
}
/* What the form keeps of a PO, so that a change whose answer was lost, or a notice that did not go out, can still be told. */
const ponSlim=po=>({id:po.id,name:po.name,code:po.code,qty:po.qty,sizes:po.sizes,fabric:po.fabric,colour:po.colour,priority:po.priority,dueDate:po.dueDate||'',poType:po.poType,reason:po.reason||'',sampleRoll:po.sampleRoll||'',oversell:!!po.oversell,work:po.work,notes:po.notes||'',sheetVersion:po.sheetVersion});
const ponPrinted=po=>(po.printLog||[]).some(l=>l.stage==='draft');
/* Somebody else saved the draft first. S.clash = the new version beside what is typed. */
const ponClash=po=>({po:Object.assign({},po,{fbKey:po.fbKey||po.id,printLog:undefined,stages:undefined}),by:po.editedBy||po.createdBy||'Someone',ver:po.sheetVersion});
/* What the first try became, when it is not the draft it was: a sentence, or ''. mine: the change on it is from this form too. */
function ponMoved(po,mine){
  const s=_powFlow(po);
  return s==='cancelled'?`${po.id} was saved by your first try, and it was cancelled after that${po.cancelledBy?' by '+po.cancelledBy:''}.`:!ponDraft(po)?`${po.id} was saved by your first try, and cutting has started from it.`
    :po.sheetVersion!==1&&!mine?`${po.id} was saved by your first try, and ${po.editedBy||'someone'} changed it after that. It is version ${po.sheetVersion} now, ${_ponNum(po.qty)} pieces.`:'';
}
/* Open POs of this product that the form had not shown. l: POs read just now. Samples are compared with samples. */
const ponUnseen=(l,S,F)=>l.filter(p=>p.flow===2&&p.tryId!==S.tryId&&(p.fbKey||p.id)!==S.edit&&powSample(p)===(S.type==='sample')&&['draft','in_progress','live'].includes(_powFlow(p))&&_powStage(p)!=='completed'
  &&![...F.open,...F.samples||[]].some(x=>x.id===p.id)&&!(S.okay||[]).includes(p.id));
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
  const at=[['the start',_powMs(p.releasedAt)],...[['cutting','Cutting'],['bundling','Bundling'],['stitching','Stitching'],['printing','Printing'],['washing','Garment dye'],['qc','QC']].map(([k,n])=>[n,_powMs(st[k]&&st[k].doneAt)])].filter(x=>x[1]);
  let days=null,slow=null;
  if(_powStage(p)==='completed'&&at.length>1&&at[0][0]==='the start'){
    at.sort((a,b)=>a[1]-b[1]);days=Math.max(1,Math.round((at[at.length-1][1]-at[0][1])/864e5));
    at.slice(1).forEach((x,i)=>{const d=(x[1]-at[i][1])/864e5;if(!slow||d>slow[1])slow=[x[0],d];});
  }
  return{id:p.id,qty:_ponNum(p.qty),sizes:p.sizes||{},fab:p.fabric||'',work:w,days,slow:slow&&slow[1]>=1?[slow[0],Math.round(slow[1])]:null,done:_powStage(p)==='completed'};
}
const _powDays=x=>Math.round(x)+(Math.round(x)===1?' day':' days');
const powSizes=it=>Object.fromEntries(it.sizes.filter(x=>x.make>0).map(x=>[x.z,x.make]));   // the suggested pieces of each size, as the plan has them
/* Is this product late? ONE rule for the form's selling panel and for the list. it: an item of the plan. late = a size is empty, or ends before new pieces could arrive (its making days);
   soon = it ends within POW_SOON days after that; next = its season has not started; ok = the rest. low = [size, days] of what ends first; the size is '' when only the whole product has a pace. */
const POW_SOON=14;
function powLate(it){
  const mk=it.making.days,z=it.sizes.filter(x=>!x.off),out=z.filter(x=>x.q!=null&&x.q<=0).map(x=>x.z),l=z.filter(x=>x.lasts!=null).sort((a,b)=>a.lasts-b.lasts)[0];
  const low=l?[l.z,l.lasts]:it.pace>0&&it.stock>0?['',it.stock/it.pace]:null,ends=low&&`${low[0]?'Size '+low[0]:'The stock'} ends ${low[1]<.5?'today':'in '+_powDays(low[1])}`;
  if(!it.days.live)return{level:'next',head:'For next season',out:false,low};
  if(it.stock===0||out.length)return{level:'late',head:it.stock===0?'Sold out now':(out.length>1?'Sizes ':'Size ')+out.join(', ')+(out.length>1?' are':' is')+' empty',out:true,none:it.stock===0?null:out,low};
  return{level:low&&low[1]<mk?'late':low&&low[1]<mk+POW_SOON?'soon':'ok',head:ends||'Enough for now',out:false,low};
}
/* The selling panel in words, from one item of the plan. Nothing is counted here; null stays "Not known". */
function ponSell(R,code,open){   // open: the open POs of the product (ponFacts), null when the POs did not load
  const NO='No selling numbers yet';
  if(R.st!=='ok')return{cls:'',head:R.wait?'Reading the selling numbers':NO,say:[R.why],again:!!R.again};
  const P=R.plan,k=P.by.has(code)?code:code.replace(/-[TB]$/,''),it=P.by.get(k),m=P.missing.find(x=>x.code===k),n=x=>x==null?'Not known':Math.round(x).toLocaleString('en-US'),pc=x=>x==null?'Not known':n(x)+(x===1?' piece':' pieces');
  if(!it||it.make==null)return{cls:'',head:NO,say:[powNoWhy(it&&it.why0||m&&m.why||'It is not in the stock list from Shopify',R.part)+'.',...m&&m.why==='No season yet'?['Set its season in the Product Library.']:[]],link:!!m&&m.why==='No season yet'};
  const d=it.days,mk=it.making,z=it.sizes.filter(x=>!x.off),L=powLate(it),day=_powDays;
  const dr=(open||[]).filter(p=>_powFlow(p)==='draft'),v={cls:'green',head:'Nothing to make now',say:[],item:it,make:it.make};
  if(!d.live)Object.assign(v,{cls:it.make>0?'amber':'green',head:'Out of season now',say:[`Its season starts in ${day(d.wait)}.`]});
  else if(L.level==='late')Object.assign(v,{cls:'red',head:L.head,say:[`New pieces need ${day(mk.days)}${L.out?'':', so it runs out first'}.`]});
  else if(it.make>0)Object.assign(v,{cls:'amber',head:'Make it soon',say:[`Every size lasts longer than the ${day(mk.days)} it takes to make.`]});
  if(it.estimate)v.say.push('The pace is an estimate from the same season last year.');
  v.dl=[['Selling',it.pace==null?'Not known':(Math.round(it.pace*10)/10).toFixed(1)+' a day'],['Stock',pc(it.stock)],['Already on order',it.p.pos===null?'Not known':it.onOrder>0?pc(it.onOrder):'None'],['Open drafts',!open?'Not known':dr.length?pc(dr.reduce((t,p)=>t+_ponNum(p.qty),0))+', not counted':'None'],['Making time',day(mk.days)+(mk.sure?'':', not sure')],
    ['Suggested',it.ignored?'Ignored in Inventory Intel':!it.made?'Not made here':it.make>0?pc(it.make):'None']];
  v.rows=z.map(x=>[x.z,x.q==null?'?':String(x.q),x.q!=null&&x.q<=0?'Out':x.lasts!=null?String(Math.round(x.lasts)):x.pace===0?'No sale':'?']);
  if(it.made&&!it.ignored&&it.make>0)v.use={qty:it.make,date:P.today,sizes:powSizes(it),small:!it.isPO};
  return v;
}

/* ── the suggestions: the plan's "Make next", late ones first, small top-ups last ── */
const POW_LEVELS=['late','soon','ok','next'],POW_TRAIN=12,POW_PRIO={late:'urgent',soon:'high'};
const powSmall=r=>r.list==='small';                                         // a top-up under STK.minPO pieces: its own group, never late or soon
const _POW_LISTS=['now','small','next'];                                    // the lists of "Make next" that can become a PO here. Bought-in products (order) and quantities that were never counted (empty) cannot. The plan has already left out what is ignored, retired, not made here, or has nothing to make
/* P: the plan (stkPlanNow). fact(code) = {code, name, colour, img, approved, open, oldies} of the library, or null; skip(code): true = never a PO (cap, retired, jeans).
   rows = to make, in order, with a rank; drafts = a draft was made already; none = nothing is counted. Quantities are the plan's own. The order inside a level is the plan's. */
function powSuggest(P,fact,skip){
  const rows=[],drafts=[],none=[],draftOf=F=>F?F.open.filter(p=>_powFlow(p)==='draft'):[];
  _POW_LISTS.forEach(list=>P.make[list].forEach(it=>{
    const F=fact(it.code),d=draftOf(F),r={code:it.code,list,it,F,late:powLate(it)};
    if(d.length)drafts.push(Object.assign(r,{d}));else rows.push(r);
  }));
  const at=r=>powSmall(r)?POW_LEVELS.length:POW_LEVELS.indexOf(r.late.level),sort=l=>l.map((r,i)=>[r,i]).sort((a,b)=>at(a[0])-at(b[0])||a[1]-b[1]).map(x=>x[0]);
  P.missing.forEach(m=>{if(skip(m.code))return;const F=fact(m.code),d=draftOf(F),r={code:m.code,m,F};if(d.length)drafts.push(Object.assign(r,{d}));else none.push(r);});
  const out=sort(rows),n=k=>powShow({rows:out},k).length;out.forEach((r,i)=>{r.rank=i+1;});
  return{rows:out,drafts:[...sort(drafts.filter(r=>r.it)),...drafts.filter(r=>r.m)],none,noSeason:none.filter(r=>r.m.why==='No season yet').length,
    n:{all:out.length,late:n('late'),soon:n('soon'),ok:n('ok'),small:n('small'),draft:drafts.length,none:none.length},pos:out.filter(r=>r.list==='now').length,
    train:out.filter(r=>r.late.level==='late'&&r.list==='now').slice(0,POW_TRAIN)};   // a top-up too small for a PO does not ride
}
const powShow=(G,k)=>k==='all'?G.rows:k==='draft'?G.drafts:k==='none'?G.none:k==='small'?G.rows.filter(powSmall):G.rows.filter(r=>!powSmall(r)&&(k==='ok'?['ok','next'].includes(r.late.level):r.late.level===k));
/* The words of one row: [what is wrong, more]. The more comes from the plan's own words (it.why, js/stock-calc.js), without what the row says anyway. */
const _POW_SAID=['empty','pace','nopace','season','making','nopo','left'];
/* Only the last 90 days of sales are read at first (part): then "no sales last year" is not known, and must not be said. */
const powNoWhy=(why,part)=>part&&/last year/.test(why||'')?'Its older sales are not read yet':why;
const powWhy=(r,part)=>r.it?[r.late.head,r.it.why.filter(w=>!_POW_SAID.includes(w.k)).map(w=>w.t).slice(0,3)]:[powNoWhy(r.m.why,part),[]];
/* The row of one product of the library, also when nothing is suggested for it. G, P: null when there are no selling numbers. */
function powRowOf(G,P,F){
  const code=F.code,r=G&&[...G.rows,...G.drafts,...G.none].find(x=>(x.F?x.F.code:x.code)===code);if(r)return r;
  const d=F.open.filter(p=>_powFlow(p)==='draft'),x=d.length?{d}:{};if(!P)return Object.assign({code,F,m:{why:''}},x);
  const k=P.by.has(code)?code:code.replace(/-[TB]$/,''),it=P.by.get(k),m=P.missing.find(y=>y.code===k);
  return Object.assign(it&&it.make!=null?{code,F,it,late:powLate(it)}:{code,F,m:{why:it&&it.why0||m&&m.why||'It is not in the stock list from Shopify'}},x);
}
function powPrefill(r,day){   // what the form opens with: the pieces only when they are suggested now
  const code=r.F?r.F.code:r.code;
  return r.rank?{code,qty:r.it.make,sizes:powSizes(r.it),priority:!powSmall(r)&&POW_PRIO[r.late.level]||'normal',from:{rank:r.rank,date:day}}:{code};
}
/* Did a PO change? Everything of a PO that can move a product on the list. */
const powPoSig=l=>(l||[]).map(p=>[p.fbKey||p.id,p.code,p.name,p.flow,p.poStatus,p.currentStage,p.qty,p.cutAt?1:0,p.entryStartedAt?1:0,p.releasedAt?1:0,p.sheetVersion,p.poType].join()).join(';');
const powOld=(at,now)=>at!=null&&now-at>864e5;                              // stock numbers of more than 24 hours

if(typeof module!=='undefined'&&module.exports)module.exports={PON_SZ,PON_WORK,PON_TEST,PON_CAP,PON_PRIO,PON_REASON,PON_NEXT,ponBlank,ponLocked,ponSet,ponSizesOf,ponRatio,ponFacts,ponHold,ponPick,ponCapped,ponCheck,ponRest,ponLeft,ponWarn,
  ponFields,ponEmb,ponSame,ponOwns,ponDraft,PON_STARTED,PON_OTHER,ponFromPO,ponOwnItem,ponKept,ponSlim,ponPrinted,ponClash,ponMoved,ponUnseen,powSample,powSmall,ponChanges,ponRecipe,ponSell,POW_SOON,POW_LEVELS,POW_TRAIN,powLate,powSizes,powSuggest,powShow,powNoWhy,powWhy,powRowOf,powPrefill,powPoSig,powOld};

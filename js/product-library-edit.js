/* product-library-edit.js: the Product Library, changing and approving (js/product-library.js reads and shows; it loads first).
   What is typed is a draft on this device, per person, until Save. A save is ONE transaction (_plibWrite) on one or more articles/{code}: it reads the record,
   stops if someone else changed the same detail, and writes only what changed, plus a line in `log` for each change.
   Trims are saved in the same transaction on their own record, trim_templates (js/trims.js, js/product-library-trims.js); they are the only detail Raees can change.
   It never writes `code`, `category`, a PO, or a price, barcode, size or piece count (those are Shopify's). */
const _PLIB_F={name:'Name',colour:'Colour',hex:'Colour marker',group:'Category',kind:'Sub-category',seasons:'Season',active:'Status',images:'Pictures',fabricTypes:'Fabric type',work:'Extra work',leadDays:'Making time',sizeChart:'Size chart',style:'Style',sizes:'Sizes made',family:'Colours of one product',trims:'Trims'};
Object.entries(_PLIB_TAGS).forEach(([k,t])=>{_PLIB_F['tags.'+k]=k==='color'?'Colour tag':t[0];});   // each tag is a detail of its own, so two people can fill different tags
const _plibShared=f=>/^(fabricTypes|work|seasons|sizeChart|leadDays|group|kind|style|trims|tags\.(?!color).*)$/.test(f);   // the details that the colours of one product share
const _PLIB_PIC=['image/jpeg','image/png','image/webp'],_PLIB_PIC_MB=10,_PLIB_MAX=20,_PLIB_DAYS=10;
const _PLIB_BAR='<div id="plib-save" hidden><div id="plib-save-t" aria-live="polite"></div><div class="plib-acts" id="plib-ab"><button id="plib-undo" data-k="undo">Undo</button><button id="plib-ok" data-k="approve">Approve</button><button id="plib-sv" data-k="save">Save</button><button id="plib-nx" class="key" data-k="next">Next</button></div></div>';
const _plibWho=u=>u?u[0].toUpperCase()+u.slice(1):'';

/* ── the draft: {code:{field:{b:what was saved when the typing began, v:what is typed}}} ── */
let _plibDr=null,_plibDrOf='',_plibDrBad=false;
function _plibDrafts(){
  const k='groovy-plib-draft:'+session.u;
  if(_plibDrOf!==k){_plibDrOf=k;try{_plibDr=JSON.parse(localStorage.getItem(k))||{};}catch(e){_plibDr={};}}
  return _plibDr;
}
function _plibDrKeep(){try{localStorage.setItem(_plibDrOf,JSON.stringify(_plibDr));_plibDrBad=false;}catch(e){_plibDrBad=true;}}
window.addEventListener('storage',e=>{if(e.key===_plibDrOf){_plibDrOf='';_plibPaint();}});   // changed in another tab
const _plibRaw=(a,f)=>f.startsWith('tags.')?_plibRaw(a&&a.tags,f.slice(5)):f==='active'?!a||a.active!==false:a&&a[f]!=null?a[f]:null;
const _plibNow=(it,f)=>f==='trims'?it.trims?it.trims.items:null:_plibRaw(it.a,f);   // what is saved for this product now
const _plibStr=v=>JSON.stringify(v==null||v===''||Array.isArray(v)&&!v.length?null:v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x);
// What the page shows: the draft, else the record, else a suggestion. sug says where a suggestion comes from ({field:'PO-12'}); it is never saved by itself.
// only: true = the record alone, 'typed' = without suggestions.
function _plibView(it,only){
  const d=only!==true&&_plibDrafts()[it.id]||{},v={sug:{}};
  Object.keys(_PLIB_F).forEach(f=>{v[f]=d[f]?d[f].v:_plibNow(it,f);});
  ['name','colour','group','kind'].forEach(f=>{if(v[f]===null)v[f]=it[f];});if(v.sizes===null)v.sizes=it.made;
  if(!only){
    const say=(f,x,from)=>{if(!d[f]&&x!=null&&_plibStr(v[f])==='null'){v[f]=x;v.sug[f]=from;}};
    if(it.po.fab)say('fabricTypes',[it.po.fab],it.po.id);say('work',it.po.work,it.po.id);
    if(it.family)(_plibModel().fam[it.family]||[]).forEach(i=>{if(i!==it&&!i.ret)['fabricTypes','work','seasons'].forEach(f=>{const x=_plibRaw(i.a,f);if(_plibStr(x)!=='null')say(f,x,'the other colours');});});
  }
  v.trims=v.trims||[];v.fabricTypes=v.fabricTypes||[];v.images=v.images||[];v.seasons=v.seasons||[];
  return v;
}
function _plibSet(it,f,v){
  const all=_plibDrafts(),d=all[it.id]=all[it.id]||{},b=d[f]?d[f].b:_plibNow(it,f);
  delete d[f];
  if(f==='trims'?trimKey(_plibTrimClean(v))!==trimKey(b)||v&&v.some(t=>t.bySize&&(!Object.keys(t.bySize).length||Object.values(t.bySize).some(x=>x.qtyPerPiece===null))):f==='sizes'&&!v.length&&it.id!=='new'||_plibStr(v)!==_plibStr(b)&&_plibStr(v)!==_plibStr(_plibView(it)[f]))d[f]={b,v};   // no size at all is not "never answered": it is asked for
  if(!Object.keys(d).length)delete all[it.id];
  _plibDrKeep();
}
function _plibClean(f,v){
  if(typeof v==='string'&&!f.startsWith('tags.'))return v.trim().slice(0,160);
  if(f==='fabricTypes')return[...new Set(v.map(x=>x.trim()).filter(Boolean))];
  if(f==='trims')return _plibTrimClean(v);
  if(f==='leadDays')return v>0?Math.min(365,Math.round(v)):null;
  if(f==='sizes')return _PLIB_MADE.filter(z=>v.includes(z));
  if(f==='tags.gsm')return v>0?Math.min(1500,Math.round(v)):null;
  if(f.startsWith('tags.')&&v){const k=f.slice(5),max=_PLIB_TAGS[k][1],l=[].concat(v).filter((x,i,a)=>a.indexOf(x)===i&&(x!==(_PLIB_ALONE[k]||[])[0]||a.every(y=>_plibBeside(k,x,y)))&&_plibList(k).some(o=>o.id===x)).slice(0,max);return l.length?max>1?l:l[0]:null;}   // only choices from the list
  if(f==='work')return v&&Object.fromEntries(Object.entries(v).map(([k,x])=>[k,{vendor:x.vendor.trim()}]));
  if(f==='sizeChart'&&v){
    const rows=v.rows.map(r=>({m:r.m.trim(),v:Object.fromEntries(Object.entries(r.v).map(([z,x])=>[z,x.trim()]).filter(x=>x[1]))})).filter(r=>r.m||Object.keys(r.v).length);
    return v.img||rows.length?{img:v.img||'',rows}:null;
  }
  return v;
}
/* What cannot be saved as it is typed: {field: why}. Nothing is changed or dropped silently: such a field stays typed, is named and marked, and every other field is saved. */
function _plibWrong(it,d){
  const o={},say=(f,bad,t)=>{if(d[f]&&bad(d[f].v))o[f]=t;},range=(f,n,lo,hi,u)=>say(f,x=>x!=null&&!(x>=lo&&x<=hi),`${n} must be between ${lo} and ${hi}${u}.`),isNew=it.id==='new';
  range('leadDays','Making time',1,365,' days');range('tags.gsm','Fabric weight',50,1500,' gsm');
  if(d.trims)say('trims',()=>true,_plibTrimStop(it)||_plibTrimBad(d.trims.v));if(!o.trims)delete o.trims;
  if(isNew)return o;   // name, category and sizes of a new product: _plibNewMust
  say('name',x=>!_plibClean('name',x||''),'A product needs a name.');
  say('sizes',x=>!_plibClean('sizes',x).length,'Keep at least one size. If it is not made any more, set the status to Retired.');
  if(d.sizes&&!o.sizes)try{_plibBarsOf(it.code,_plibClean('sizes',d.sizes.v),it.a);}catch(e){if(!e.say)throw e;o.sizes=e.say;}
  return o;
}
// The barcodes of a product with these sizes. They make themselves: CODE-SIZE, for each size that has none here or on Shopify.
function _plibBarsOf(code,sizes,a){
  const bars=Object.assign({},a&&a.bars),M=_plibModel(),it=M.by.get(code);
  sizes.forEach(z=>{
    if(bars[z]||it&&(it.v[z]||[]).length)return;
    const b=code+'-'+(z==='One size'?'ONE':z);if((M.bars[b]||[]).some(h=>h.it.code!==code))throw _plibStop(`The barcode ${b} is already on ${M.bars[b][0].it.name}.`);
    bars[z]=b;
  });
  return bars;
}
// A short text of a value, for the list of changes.
function _plibSay(f,v){
  if(f==='trims')return trimSay(v);
  const t=v===null||_plibStr(v)==='null'?'empty':f==='active'?(v?'In use':'Retired'):f==='images'?_plibWords(v.length,'picture'):f==='fabricTypes'?v.join(', '):f==='leadDays'?_plibWords(v,'day'):
    f==='seasons'?v.map(x=>(_plibSeasons().find(s=>s.id===x)||{name:x}).name).join(', '):f==='sizes'?v.join(' '):f==='tags.gsm'?v+' gsm':f.startsWith('tags.')?[].concat(v).map(x=>_plibName(f.slice(5),x)).join(', '):f==='family'?'with '+String(v).split('.')[0]:f==='work'?_PLIB_WORK.filter(k=>v[k[0]]).map(k=>k[1]+(v[k[0]].vendor?' ('+v[k[0]].vendor+')':'')).join(', ')||'No extra work':
    f==='sizeChart'?[v.img?'a picture':'',v.rows.length?_plibWords(v.rows.length,'measure'):''].filter(Boolean).join(', '):String(v);
  return t.length>90?t.slice(0,87)+'...':t;
}
// What changed in a size chart, for the list of changes: only the numbers that differ, "Chest S: 19" to "29". The old numbers are kept nowhere else.
function _plibChartSay(was,now){
  const cells=c=>{const o={},n={};(c&&c.rows||[]).forEach(r=>{const m=r.m.trim()||'No name',i=n[m]=(n[m]||0)+1,k=i>1?m+' '+i:m,v=Object.entries(r.v);v.forEach(([z,x])=>{o[k+' '+z]=x;});if(!v.length)o[k]='no numbers';});return o;};
  const A=cells(was),B=cells(now),keys=[...new Set([...Object.keys(A),...Object.keys(B)])].filter(k=>A[k]!==B[k]),pic=(was&&was.img||'')!==(now&&now.img||''),cut=t=>t.length>900?t.slice(0,897)+'...':t;
  if(!was||!keys.length&&!pic)return[_plibSay('sizeChart',was),_plibSay('sizeChart',now)];
  const say=(o,img,p)=>[...pic?[img?p:'no picture']:[],...keys.map(k=>k+': '+(o[k]||'empty'))].join(', ');
  return[cut(say(A,was.img,'the old picture')),!now?'empty':keys.length===1&&!pic?B[keys[0]]||'empty':cut(say(B,now.img,'a new picture'))];
}
const _plibChartOdd=v=>(v&&v.rows||[]).flatMap(r=>Object.entries(r.v).filter(([,x])=>x.trim()&&(!/\d/.test(x)||/^\s*[-\u2212]/.test(x))).map(([z,x])=>`${r.m.trim()||'No name'} ${z}: ${x.trim()}`));   // not a measurement at first sight
async function _plibChartAsk(d){   // true = save it, false = save the rest without it
  const l=d.sizeChart?_plibChartOdd(d.sizeChart.v):[];
  return!l.length||!!await poAsk(`This does not look like a measurement in the size chart: ${l.slice(0,6).join(', ')}${l.length>6?' and '+(l.length-6)+' more':''}. Save it anyway?`,{ok:'Save it',no:'Leave it out'});
}
// Retiring stops no PO: when one is still open, the person is told and asked. True = retire, false = save the rest without it.
const _plibOpenPOs=it=>it.pos.filter(p=>porStageOf(p)!=='completed').map(p=>p.id||p.fbKey);
const _plibNames=L=>L.slice(0,8).join(', ')+(L.length>8?' and '+(L.length-8)+' more':'');
function _plibRetireNote(L){   // L: the products that would be retired
  const open=L.filter(i=>_plibOpenPOs(i).length);
  return!_plibPosOk()?'The POs have not loaded, so it is not known whether one is still open.':open.length?`Still open: ${_plibNames(open.map(i=>`${_plibOpenPOs(i).join(' and ')} for ${i.name} (${i.code})`))}. An open PO goes on as it is.`:'';
}
async function _plibRetireAsk(L){const t=_plibRetireNote(L);return!t||!!await poAsk(`Retire ${L[0].name}? ${t}`,{ok:'Retire',no:'Not now'});}
const _plibGet=id=>id==='new'?_plibNewIt():_plibModel().by.get(id);
const _plibCur=()=>_plib.r.tab==='fill'?_plibFillIt():_plib.r.tab==='new'?_plibGet('new'):_plib.r.tab==='p'?_plibGet(_plib.r.a[0]):null;   // the product that is open
const _plibNoEdit=it=>!plibCanEdit()?'Only trims can be changed here.':!it.code&&it.id!=='new'?'This product needs a code first. After that everything here can be edited.':!_plibD.art?'The products have not loaded, so nothing can be changed now.':'';
// The important details that are missing, in words. Approving needs all of them, also inside the save (_plibNext). Saving and New PO need none.
const _plibNeed=(it,v)=>_PLIB_CHECKS.filter(c=>c[2]&&_plibHas(it,v,c[0])===false).map(c=>c[0]==='work'&&v.work?'a vendor':c[6]);

/* ── saving ── */
const _plibBusy=new Set();
let _plibTry=[],_plibNewN=0;   // [code, time] of the tries to create the draft 'new' whose answer did not come; how many such drafts there were
const _plibNewGone=()=>{_plibTry=[];_plibNewN++;};
const _plibStop=t=>Object.assign(new Error(t),{say:t});   // ends a save with a message for the person
function _plibKeep(){if(window.siCache&&!window.__gvSignOutStarted)window.siCache.put('plib2',_plibD);}
/* Every save of a product goes through here. jobs: [{code, want:{field:[value when typing began, new value]}, approve}], all of them or none.
   A new value can be a function of the saved one (bulk changes). A new product: {make:'GS' its code letters, code: only when it is agreed already, extra}.
   want.trims goes to the trim list of the product; a job with nothing else does not touch articles. other: true = yes, take over a list of another product.
   Gives {ok,codes}, {err} or {clash:[{f,mine,theirs,by}]}. */
async function _plibWrite(jobs,quiet){
  const keys=jobs.map(j=>j.key||j.code||'new'),at=new Date().toISOString(),by=session.u;let out;
  const only=j=>j.want&&j.want.trims&&!j.make&&!j.approve&&Object.keys(j.want).length===1;   // nothing but trims
  if(!plibCanEdit()&&!(plibCanTrim()&&jobs.every(only)))return{err:'Only Afnan, Ammar and Mustafa can change products.'};
  if(keys.some(k=>_plibBusy.has(k)))return{err:'It is already being saved.'};
  if(navigator.onLine===false)return{err:'No connection. Nothing was saved. Your changes are kept here.'};
  keys.forEach(k=>_plibBusy.add(k));if(!quiet)_plibPaint();
  try{
    const ids=await Promise.all(jobs.map(j=>j.want&&j.want.trims&&j.code&&!j.make?trimTplIds(j.code):[]));   // which list, now
    await runTransaction(db,async tx=>{
      const cats={};out=[];
      for(const j of jobs){   // every read comes before the first write
        const o={j,code:j.code,a:null,clash:[],need:[],only:only(j),pre:j.make||/^[A-Z]+/.exec(j.code)[0]};out.push(o);
        if(j.make&&!j.code)for(const [c,t] of _plibTry){   // the first try was saved but the answer was lost: it is the same product, not a second one
          const s=await tx.get(doc(db,'articles',c)),x=s.exists()?s.data():null;
          if(x&&x.createdAt===t&&x.createdBy===by){o.code=c;o.a=x;o.j=Object.assign({},j,{make:'',want:Object.fromEntries(Object.entries(j.want).map(([f,w])=>[f,f==='trims'?w:[null,()=>w[1]]]))});break;}
        }
        if(j.make&&!o.code){const f=await plibFreeCode(tx,o.pre);o.code=f.code;cats[o.pre]={was:f.cat,next:0};_plibTry.push([o.code,at]);}
        if(j.want&&j.want.trims){o.tid=ids[out.length-1][0]||trimTplId(o.code);const s=await tx.get(doc(db,'trim_templates',o.tid));o.tw=s.exists()?s.data():null;if(o.j!==j)o.j.want.trims=[o.tw&&o.tw.items||[],j.want.trims[1]];}
        if(o.only||j.make&&!j.code)continue;
        const s=await tx.get(doc(db,'articles',o.code));o.a=s.exists()?s.data():null;
        if(o.a&&j.make)throw _plibStop('The code '+o.code+' is already used.');
        if(!o.a&&!cats[o.pre]){const c=await tx.get(doc(db,'tac_categories',o.pre));cats[o.pre]={was:c.exists()?c.data():null,next:0};}
      }
      out.forEach(o=>{if(!o.only)_plibNext(o,at,by);if(o.tid)_plibTrimNext(o);});
      if(out.some(o=>o.clash.length||o.need.length))return;
      out.forEach(o=>{
        if(o.tr)tx.set(doc(db,'trim_templates',o.tid),o.tr);
        if(!o.ch)return;
        const ref=doc(db,'articles',o.code);
        if(o.a)tx.update(ref,o.ch);else{tx.set(ref,o.rec);const c=cats[o.pre];c.next=Math.max(c.next,Number(/\d+/.exec(o.code)[0])+1,plibNextCode(o.pre).n);}
      });
      Object.entries(cats).forEach(([pre,c])=>{   // the next new code must not be one of these
        const ref=doc(db,'tac_categories',pre);
        if(!c.was&&c.next)tx.set(ref,Object.assign(_plibCatRec(pre),{nextNumber:c.next,updatedAt:at,updatedBy:by}));
        else if(c.next>(c.was&&c.was.nextNumber||0))tx.update(ref,{nextNumber:c.next,updatedAt:at,updatedBy:by});
      });
    });
  }catch(e){
    if(e&&e.say)return{err:e.say};
    console.warn('[library] save:',e);
    return{err:(e&&e.code)==='permission-denied'?'The app did not allow this save. Nothing was saved. Your changes are kept here.':'It could not be saved. Check the connection and try again. Your changes are kept here.'};
  }finally{keys.forEach(k=>_plibBusy.delete(k));}
  out.forEach(o=>{   // the list and the device copy follow without a reload, also when the save stopped
    if(o.tid&&(o.tr||o.tw))trimTplHeld(o.tid,o.tr||o.tw);
    const rec=o.rec||o.a;if(!rec)return;
    _plibD.art[o.code]=Object.assign({},rec,{id:o.code});
  });
  _plibM=null;if(!quiet)_plibKeep();
  const stop=out.find(o=>o.clash.length||o.need.length),many=stop&&jobs.length>1?(stop.a&&stop.a.name||stop.code)+' ('+stop.code+'): ':'';
  if(!stop)return{ok:true,codes:out.map(o=>o.code)};
  if(stop.need.length)return{err:many+'Still needed: '+stop.need.join(', ')+'. Nothing was saved.'};
  return stop===out[0]?{clash:stop.clash}:{err:many+'someone changed '+stop.clash.map(c=>_PLIB_F[c.f].toLowerCase()).join(', ')+' meanwhile. Nothing was saved on any colour. Look at it, then save again.'};
}
// The record of the code letters in tac_categories. The names in this list are the old ones that differ from the sub-category.
const _PLIB_CATS={GB:'Blank Tees',GP:'Graphic / Printed Tees',GTT:'Tank Tops / Sando',GBT:'Baby Tees',GHZ:'Zipper Hoodies',GO:'Jackets & Outerwear',GD:'Denims',GST:'Sweatpants & Trousers',GCO:'Co-Ord Sets (Top/Bottom)',CJ:'Racer Jerseys',CB:'24/7 Blanks',CP:'Graphic Tees',CS:'Cuban Shirts',CC:'Cargo',AP:'Graphic Tees',ATT:'Tank Tops',AST:'Sweatpants & Trousers'};
const _plibCatRec=pre=>({prefix:pre,brand:{C:'cultured',A:'against'}[pre[0]]||'groovy',label:_PLIB_CATS[pre]||(_PLIB_KINDS.find(k=>k[0].split(' ').includes(pre))||[0,0,pre])[2],form:pre==='GCO'?'NNN-TB':'NNN'});
// One record after its changes.
function _plibNext(o,at,by){
  const {j,a,code}=o,ch={},log=[];
  Object.entries(j.want||{}).forEach(([f,[base,mine]])=>{
    if(f==='trims')return;   // _plibTrimNext
    const now=_plibRaw(a,f),free=typeof mine==='function',val=free?mine(now):mine;
    if(_plibStr(now)===_plibStr(val))return;
    if(!free&&_plibStr(now)!==_plibStr(base)){o.clash.push({f,mine:val,theirs:now,by:((a&&a.log||[]).filter(l=>l.f===f).pop()||{by:a&&a.updatedBy}).by});return;}
    if(f.startsWith('tags.')){const k=f.slice(5),t=ch.tags=ch.tags||Object.assign({},a&&a.tags);if(val===null)delete t[k];else t[k]=val;if(t.sure){t.sure=Object.assign({},t.sure);delete t.sure[k];}}   // a tag set by a person is no longer a guess
    else ch[f]=val;
    if(!j.make){const [from,to]=f==='sizeChart'?_plibChartSay(now,val):[_plibSay(f,now),_plibSay(f,val)];log.push({at,by,f,from,to});}
  });
  if(o.clash.length)return;
  const c=_plibCatRec(o.pre),base=a||Object.assign({code,name:j.name,brand:c.brand,category:o.pre,active:true,source:'library',createdAt:at,createdBy:by},j.extra);
  if(ch.sizes){const bars=_plibBarsOf(code,ch.sizes,a);if(_plibStr(bars)!==_plibStr(a&&a.bars||{}))ch.bars=bars;}
  const next=Object.assign({},base,ch),full=(next.fabricTypes||[]).length&&next.work&&Object.values(next.work).every(x=>x.vendor);
  if(a&&a.approved&&!full&&('fabricTypes' in ch||'work' in ch)){ch.approved=null;log.push({at,by,f:'approved',from:'Approved',to:'Not approved'});}
  else if(j.approve&&!next.approved){
    const it=_plibModel().by.get(code)||{id:'new'};
    o.need=_plibNeed(it,{images:next.images||[],fabricTypes:next.fabricTypes||[],work:next.work,colour:'colour' in ch?ch.colour:next.colour||it.colour,sizes:next.sizes||it.made||[]});
    if(o.need.length)return;
    ch.approved={by,at};log.push({at,by,f:'approved',from:'Not approved',to:'Approved'});
  }
  if(!a&&(j.make||log.length))log.unshift({at,by,f:'new',from:'',to:''});
  if(!log.length)return;
  Object.assign(ch,{log:[...(a&&a.log||[]),...log],updatedAt:at,updatedBy:by});
  o.ch=ch;o.rec=Object.assign(base,ch);
}
// What goes to the other colours when a shared detail is saved for all: go = the jobs, keep = [name, fields] of the colours whose own value differs and stays.
function _plibSpread(it,d){
  const go=[],keep=[];
  _plibFam(it).filter(i=>i!==it).forEach(i=>{
    const want={},own=[],mine=f=>_plibStr(_plibClean(f,d[f].v)),differs=f=>{if(f==='trims')return i.tpl&&i.trimsOther||!!i.trims&&![d[f].b,_plibClean(f,d[f].v)].some(x=>trimKey(x)===trimKey(i.trims.items));const x=_plibStr(_plibRaw(i.a,f));return x!=='null'&&x!==_plibStr(d[f].b)&&x!==mine(f);};
    Object.keys(d).filter(_plibShared).forEach(f=>{
      if(differs(d.kind&&/^(group|style)$/.test(f)?'kind':f))own.push(f);else want[f]=[_plibNow(i,f),_plibClean(f,d[f].v)];   // category, sub-category and style go together
    });
    if(Object.keys(want).length)go.push({code:i.code,name:i.name,names:i.real,want});if(own.length)keep.push([_plibColour(i),own]);
  });
  return{go,keep};
}
/* Save one product, whatever is still missing on it. all: its shared details also on the other colours, in the same transaction. other: the trims of another product under this code
   may be taken over. skip: {field: why} the person chose to leave out. A field that is wrong or left out stays typed and comes back in `left`; the others are saved. Anything but ok leaves the draft as it was. */
async function plibSave(code,approve,all,other,skip,quiet){
  const it=_plibModel().by.get(code),typed=_plibDrafts()[code]||{},left=it?Object.assign({},skip,_plibWrong(it,typed)):{},d=Object.fromEntries(Object.entries(typed).filter(([f])=>!left[f])),bad=!plibCanTrim()?'Only Afnan, Ammar and Mustafa can change products.':!it?'This product is not in the list.':!approve&&typed.trims&&Object.keys(typed).length===1?_plibTrimStop(it):_plibNoEdit(it)||(approve&&!_plibD.shop?'The Shopify copy has not loaded, so it is not known what is missing. Press Refresh first.':'');
  if(bad)return{err:bad};
  const view=_plibView(it),want={};
  Object.keys(d).forEach(f=>{want[f]=[d[f].b,_plibClean(f,d[f].v)];});
  if(Object.keys(left).length&&!Object.keys(want).length&&!approve)return{err:Object.values(left).join(' ')+' Nothing was saved.',left};
  if(approve)['fabricTypes','work'].forEach(f=>{if(view.sug[f])want[f]=[null,view[f]];});
  const r=await _plibWrite([{code,name:view.name,names:[view.name,...it.real],want,approve,other},...all?_plibSpread(it,d).go:[]],quiet);
  if(r.ok)_plibDone(code,want);if(Object.keys(left).length)r.left=left;
  return r;
}
function _plibDone(id,want,to){   // the draft goes. What was typed while it was saving is still a draft (to: on the product that was just made)
  const all=_plibDrafts(),left=all[id];if(!left)return;
  const key=f=>f==='trims'?trimKey:_plibStr;
  Object.keys(left).forEach(f=>{if(!want[f])return;if(key(f)(_plibClean(f,left[f].v))===key(f)(want[f][1]))delete left[f];else left[f].b=want[f][1];});
  if(to){delete all[id];all[to]=left;}
  if(!Object.keys(left).length)delete all[to||id];
  _plibDrKeep();
}
async function _plibSaveNow(approve){   // true = everything typed is saved
  if(_plib.r.tab==='new')return _plibCreateNow(approve);
  _plibTake(_plibCur());
  const code=_plib.r.a[0],it=_plibModel().by.get(code),d=_plibDrafts()[code]||{},skip={},only=!approve&&d.trims&&Object.keys(d).length===1,other=!!d.trims&&it.trimsOther;
  if(other&&!await poAsk(`The trims under the code ${code} were saved for "${it.trims.name}". Change them to the trims of "${_plibView(it).name}"? The other product then has no trims under this code. The old ones stay in the list of changes.`,{ok:'Change them',no:'Leave them'}))skip.trims=_PLIB_OUT;
  if(!(only&&(it.tpl||other))&&it.two&&!(it.a&&it.a.log&&it.a.log.length)&&!await poAsk(`Two names use the code ${code}: ${it.two.map(n=>'"'+n[1]+'"').join(' and ')}. What you save goes to "${_plibView(it).name}". If they are two products, one needs its own code first.`,{ok:'Save anyway',no:'Go back'}))return;
  if(!await _plibChartAsk(d))skip.sizeChart=_PLIB_OUT;
  if(d.active&&d.active.v===false&&!await _plibRetireAsk([it]))skip.active=_PLIB_OUT;
  const r=await plibSave(code,approve,!_plib.one.has(code),other&&!skip.trims,skip),rest=r.left&&Object.keys(r.left);
  _plib.msg=r.ok&&!rest?null:{code,ok:r.ok,err:rest&&!r.ok&&!r.clash?'':r.err,clash:r.clash,left:r.left};
  if(r.ok){_plibFresh();showToast((approve?'Saved and approved.':r.codes.length>1?`Saved on ${r.codes.length} colours.`:'Saved.')+(rest?` Not saved yet: ${rest.map(f=>_PLIB_F[f].toLowerCase()).join(', ')}.`:d.trims?' The trims apply from the next PO.':''));}
  _plibPaint();if(rest&&_plibCur()&&_plibCur().id===code)_plibSpot(rest[0]);
  return r.ok&&!rest;
}
const _PLIB_OUT='You left this out. It is not saved yet.';
const _plibFresh=()=>{const b=document.getElementById('plib-body');b._h='';b.querySelectorAll('[data-p]').forEach(x=>{x.dataset.d=1;});};   // draw every part again, whatever is typed in it
// Several at once from "To approve": each its own transaction, so one that fails does not stop the others.
async function plibApproveMany(codes){
  const list=codes.slice(0,_PLIB_MAX),res=await Promise.all(list.map(c=>plibSave(c,true)));
  _plib.failed=list.map((c,i)=>res[i].ok?'':`${_plibModel().by.get(c).name} (${c}): ${res[i].clash?'someone changed it meanwhile. Open it to look.':res[i].err}`).filter(Boolean);
  list.forEach((c,i)=>{if(res[i].ok)_plib.tick.delete(c);});
  const n=list.length-_plib.failed.length;if(n)showToast(_plibWords(n,'product')+' approved.');
  _plibPaint();
}

/* ── what the page does ── */
function _plibEdit(t){   // one input on the product page
  const it=_plibCur(),{e,i,z}=t.dataset;if(!it)return;
  if(e==='trims')return _plibTrimEdit(t,it);
  if(_plibNoEdit(it))return;
  const v=_plibView(it);let x=t.value;
  if(e==='kind'){const [g,k]=x.split('|');_plibSet(it,'group',g);x=k||'';if(!_plibList(g+' > '+x).some(o=>o.id===v.style))_plibSet(it,'style',null);}
  else if(e==='style')x=x||null;
  else if(e==='sizes')x=_PLIB_MADE.filter(z=>z===i?t.checked:v.sizes.includes(z));
  else if(e.startsWith('tags.')){const l=v[e]||[];x=i==='+'?_plibLed(e.slice(5),[...l.filter(y=>_plibBeside(e.slice(5),x,y)),x]):i?_plibLed(e.slice(5),l.filter(y=>y!==i)):x;if(!x.length)x=null;else if(e==='tags.gsm')x=Number(x);}
  else if(e==='active')x=x==='1';
  else if(e==='leadDays')x=x===''?null:Number(x);
  else if(e==='seasons')x=_plibSeasons().map(s=>s.id).filter(s=>s===i?t.checked:v.seasons.includes(s));
  else if(e==='work'){
    const w=Object.assign({},v.work);
    w[i]={vendor:x};x=w;
  }
  else if(e==='sizeChart'){const c=_plibChart(v);if(z)c.rows[i].v[z]=x;else c.rows[i].m=x;x=c;}
  if(t.validity&&t.validity.badInput)x=0;   // a number box that holds no number, such as "1e": it is named when saving, not lost
  _plibSet(it,e,x);delete t.dataset.none;
  const p=t.closest('[data-p]');if(p)p.dataset.d=1;   // what is typed is not in the drawn text: draw this part again next time
  document.getElementById('plib-body')._h='';
  if(t.type==='checkbox'||t.tagName==='SELECT')_plibPaint();else _plibTyped();   // typing never redraws the page
}
function _plibTyped(){_plibBar();_plibMarkNow();}
const _plibChart=v=>v.sizeChart?JSON.parse(JSON.stringify(v.sizeChart)):{img:'',rows:[]};
const _plibChartSizes=(it,v)=>[...new Set([...it.sizes.length?it.sizes:['XS','S','M','L','XL','2XL'],...(v.sizeChart?v.sizeChart.rows:[]).flatMap(r=>Object.keys(r.v))])];
// Rows copied from a sheet: the measure, then one number a size. A first row with the size names is understood.
function _plibPaste(it,text){
  const v=_plibView(it),c=_plibChart(v),rows=text.replace(/\r/g,'').split('\n').filter(l=>l.trim()).map(l=>l.split('\t').map(x=>x.trim()));
  let sizes=_plibChartSizes(it,v);
  const head=rows[0].slice(1).map(x=>_plibSize(x.toUpperCase()));
  if(head.some(x=>sizes.includes(x)||_PLIB_SIZES.includes(x))){sizes=head;rows.shift();}
  rows.forEach(r=>{let o=c.rows.find(x=>x.m.trim().toLowerCase()===r[0].toLowerCase());if(!o)c.rows.push(o={m:r[0],v:{}});r.slice(1).forEach((x,i)=>{if(sizes[i]&&x)o.v[sizes[i]]=x;});});
  c.rows=c.rows.filter(r=>r.m.trim()||Object.keys(r.v).length);
  _plibSet(it,'sizeChart',c);
}
async function _plibUpload(files,code,f){
  const bad=files.filter(x=>!_PLIB_PIC.includes(x.type)||x.size>_PLIB_PIC_MB*1048576),good=files.filter(x=>!bad.includes(x)),fail=[];
  const who=session.u,nth=_plibNewN;_plib.up[code]=(_plib.up[code]||0)+good.length;_plibPaint();
  const got=(await Promise.all(good.map(x=>uploadToCloudinary(x).catch(e=>{console.warn('[library] picture:',e);fail.push(x);return'';})))).filter(Boolean);
  _plib.up[code]-=good.length;
  if(!plibCanEdit()||session.u!==who||code==='new'&&nth!==_plibNewN)return _plibPaint();   // that draft is gone: the picture belongs to no other
  const it=_plibGet(code),v=_plibView(it);
  if(got.length)_plibSet(it,f,f==='images'?[...v.images,...got]:Object.assign(_plibChart(v),{img:got[0]}));
  if(bad.length||fail.length)showToast([bad.length?`${bad.map(x=>x.name).join(', ')} was not added. Use a JPG, PNG or WebP picture under ${_PLIB_PIC_MB} MB.`:'',fail.length?`${fail.map(x=>x.name).join(', ')} did not upload. Please try again.`:''].filter(Boolean).join(' '),true);
  _plibPaint();
}
function _plibEditOn(el){
  const on=e=>{const t=e.target,d=t.dataset;
    if(t.type==='file'){if(e.type==='change'){const l=[...t.files];t.value='';if(l.length){if(d.n==='load')_plibLdFile(l[0]);else _plibUpload(l,_plibCur().id,d.up);}}}
    else if(d.e)_plibEdit(t);
    else if(d.sf){_plib.sf=_plib.sf||_plibSeasonForm();_plib.sf[d.i][d.sf]=t.value;}
    else if(d.t){if(t.checked)_plib.tick.add(d.t);else _plib.tick.delete(d.t);_plibPaint();}
    else if(d.n)_plibNewOn(t,d);
    else if(d.who!=null){_plib.who=t.value;_plib.n=_PLIB_PAGE;_plibPaint();}
  };
  el.addEventListener('input',e=>{if(!/^(checkbox|file|select-one)$/.test(e.target.type))on(e);});
  el.addEventListener('change',e=>{
    if(/^(checkbox|file|select-one)$/.test(e.target.type))on(e);
    else if(e.target.dataset.w==='item'){   // a trim was chosen: show its price. If the mouse is still down, wait, so the button under it is not drawn away
      const show=()=>setTimeout(_plibPaint);if(document.querySelector(':active'))document.addEventListener('mouseup',show,{once:true});else show();
    }
  });
  el.addEventListener('paste',e=>{
    const text=e.clipboardData&&e.clipboardData.getData('text')||'';if(e.target.dataset.e!=='sizeChart'||!text.includes('\t'))return;
    e.preventDefault();_plibPaste(_plibCur(),text);_plibFresh();_plibPaint();
  });
}
async function _plibDo(k,v,b){   // the buttons (data-k)
  const M=_plibModel(),it=_plibCur(),view=it&&_plibView(it),all=_plibDrafts(),pics=it&&view.images;
  if(k==='save'||k==='approve')return _plibSaveNow(k==='approve');
  if(k==='next')return _plibNextNow();
  if(k==='ok')return plibApproveMany([v]);
  if(k==='spot')return _plibSpot(v);
  if(k==='okmany')return plibApproveMany(_plibTicked(M));
  if(k==='tick')_plibToApprove(M).filter(i=>_plibCanTick(i)).slice(0,_PLIB_MAX).forEach(i=>_plib.tick.add(i.id));
  else if(k==='untick')_plib.tick.clear();
  else if(k==='undo'){if(!await poAsk('Throw away the changes that are not saved?',{ok:'Throw away',no:'Keep them'}))return;delete all[it.id];if(it.id==='new')_plibNewGone();_plibDrKeep();_plib.msg=null;_plibFresh();}
  else if(k==='mine'||k==='theirs'){
    const c=_plib.msg.clash.splice(v,1)[0],d=all[it.id]=all[it.id]||{};
    if(k==='mine')d[c.f]={b:c.theirs,v:c.mine};else delete d[c.f];
    if(!Object.keys(d).length)delete all[it.id];
    if(!_plib.msg.clash.length)_plib.msg=null;
    _plibDrKeep();_plibFresh();
  }
  else if(k==='first')_plibSet(it,'images',[pics[v],...pics.filter((x,i)=>i!=v)]);
  else if(k==='nopic')_plibSet(it,'images',pics.filter((x,i)=>i!=v));
  else if(k==='row'||k==='norow'||k==='nochart'){const c=_plibChart(view);if(k==='row')c.rows.push({m:'',v:{}});else if(k==='norow')c.rows.splice(v,1);else c.img='';_plibSet(it,'sizeChart',c.img||c.rows.length?c:null);}
  else if(_PLIB_DO[k]){await _PLIB_DO[k](v,it);}
  else if(k==='all'||k==='one')_plib.one[k==='one'?'add':'delete'](it.id);
  else if(k==='seasons')return _plibSaveSeasons();
  else if(k==='noseasons')_plib.sf=_plib.sErr=null;
  _plibPaint();
  if(k==='row'){const l=document.querySelectorAll('.plib-ch tr>th [data-e]');if(l.length)l[l.length-1].focus();}
}

/* ── one product: a list of groups on the left, one group open on the right. The list is the menu, the marks and the summary ── */
// Key, 1 = important, 0 = less important, 2 = only to look at, the name in the list, the title when it is open, its fields. #library/p/CODE/key opens one.
const _PLIB_GRP=[['pic',1,'Picture','Which picture?',['images']],['name',1,'Name, colour, category','What is it called?',['name','colour','hex','group','kind','active']],['fab',1,'Fabric type','Which fabric?',['fabricTypes']],
  ['sizes',1,'Sizes','Which sizes do we make?',['sizes']],['work',1,'Extra work','Any extra work?',['work']],['chart',0,'Size chart','What are its measurements?',['sizeChart']],['trims',0,'Trims','Which trims go on one piece?',['trims']],
  ['season',0,'Season, making time','When do we sell it, and how long does it take?',['seasons','leadDays']],['tags',0,'Tags','Which tags fit it?',['style']],['bars',0,'Pieces and barcodes','Pieces and barcodes',[]],['past',2,'POs and changes','POs and changes',[]],['fam',2,'Other colours','Its other colours',[]]];
const _plibGrp=k=>_PLIB_GRP.find(g=>g[0]===k),_plibFieldGrp=f=>f.startsWith('tags')?'tags':(_PLIB_GRP.find(g=>g[4].includes(f.split('.')[0]))||['name'])[0];
const _plibGrps=isNew=>isNew?['name','sizes','pic','fab','work','chart','trims','season','tags'].map(_plibGrp):_PLIB_GRP;   // a new product starts with what it needs to be created
const _plibAt=()=>_plib.r.tab==='new'?0:1;
// The group that is open. Any other word in the address is a size: it opens its barcode. No word: the first group that is not finished, and it stays open while the person fills it.
function _plibPt(){
  const a=_plib.r.a,i=_plibAt(),x=a[i];if(x)return _plibGrp(x)?x:'bars';
  const it=_plibCur(),k=it?_plibStops(it)[0]||(i?'pic':'name'):'pic';if(it&&_plibD.art&&_plibD.shop)a[i]=k;
  return k;
}
const _plibStops=it=>{const v=_plibView(it,'typed'),G=_plibNoEdit(it)?[]:plibGaps(it,v).filter(g=>g.k!=='bars'&&g.k!=='code').map(g=>g.grp);return _plibGrps(it.id==='new').map(g=>g[0]).filter(k=>G.includes(k));};   // a barcode comes from Shopify: there is nothing to fill
function _plibPtGo(k){   // another group of the same product. What is typed is in the draft; Back still leaves the product
  const h=_plibHref(..._plib.r.tab==='new'?['new']:['p',_plib.r.a[0]],k),it=_plibCur();
  if(_plib.seen.id!==it.id)_plib.seen={id:it.id};_plib.seen[_plibPt()]=1;_plib.gl=false;_plib.fq='';_plib.fab2=false;
  history.replaceState(null,'',h);_plibOpen(_plibParse(h));_plibPaint();_plibTrimLook();
  const e=document.getElementById('plib-pan');if(e)e.scrollTop=0;
}
// What each field says beside its label: {field:[state, words]}. need = important and empty, soft = empty, bad = it stopped at the last save.
function _plibMarks(it,v){
  const S={},m=_plib.msg&&_plib.msg.code===it.id&&_plib.msg.left||{},d=_plibDrafts()[it.id]||{},now=_plibWrong(it,d);
  if(_plibNoEdit(it))return S;
  plibGaps(it,v).forEach(g=>{
    if(g.k==='work'&&v.work)Object.keys(v.work).forEach(k=>{if(!v.work[k].vendor.trim())S['work.'+k]=['need','Add the vendor'];});
    else if(g.k==='tags')_PLIB_MUST.forEach(k=>{if(!_plibTagOn(v,k))S[k==='style'?k:'tags.'+k]=['soft','Not filled'];});
    else S[g.f]=[g.imp?'need':'soft',g.ask];
  });
  Object.keys(m).forEach(f=>{const t=now[f]||(d[f]&&m[f]===_PLIB_OUT?m[f]:'');if(t)S[f]=['bad',t];});
  return S;
}
// A saved value in two or three words, for the list on the left.
const _plibRange=l=>{const a=l.map(z=>_PLIB_SIZES.indexOf(z));return l.length>2&&a.every((x,i)=>x>=0&&(!i||x===a[i-1]+1))?l[0]+' to '+l[l.length-1]:l.join(' ');};
function _plibShort(it,v,k){
  const ch=v.sizeChart,n=['style',...Object.keys(_PLIB_TAGS)].filter(t=>_plibTagOn(v,t)).length;
  return{pic:()=>v.images.length?_plibWords(v.images.length,'picture'):it.s&&it.s.img?'From Shopify':'',name:()=>v.kind,fab:()=>v.fabricTypes.join(', '),sizes:()=>_plibRange(v.sizes),work:()=>v.work?_plibWorkText(v.work):'',chart:()=>ch?ch.rows.length?_plibWords(ch.rows.length,'measure'):'A picture':'',trims:()=>v.trims.length?_plibWords(v.trims.length,'trim'):'',
    season:()=>v.seasons.length?_plibSaySeas(v.seasons):'',tags:()=>n?_plibWords(n,'tag'):'',bars:()=>it.sizes.length?_plibWords(it.sizes.length,'size'):'',past:()=>{const p=_plibPosOk()?_plibOpenPOs(it).length:null;return p===null?'Not loaded':p?_plibWords(p,'open PO'):'No open PO';},fam:()=>_plibFam(it).length>1?_plibWords(_plibFam(it).length,'colour'):'Only this one'}[k]();
}
const _plibSaySeas=l=>l.length===_plibSeasons().length?'All year':_plibSeasons().filter(s=>l.includes(s.id)).map(s=>s.name).join(', ');
// The state of a group: [class, words].
function _plibGrpSay(it,k,v,S){   // v: the page as it is, with suggestions
  const G=_plibGrp(k),d=_plibDrafts()[it.id]||{},t=_plibView(it,'typed'),mine=f=>_plibFieldGrp(f)===k,val=_plibShort(it,t,k),off=_plibNoEdit(it)||t.active===false||t.group===_PLIB_OLD;
  if(Object.keys(S).some(f=>S[f][0]==='bad'&&mine(f)))return['bad','Look at this'];
  if(it.id!=='new'&&Object.keys(d).some(mine))return['draft','Not saved'];
  const gap=off?[]:plibGaps(it,t).filter(g=>g.grp===k),sug=Object.keys(v.sug).some(mine);
  if(gap.length)return sug?['sug','Check it']:gap.some(g=>g.imp)?['need','Missing']:['soft',k==='bars'?'Missing':'Not filled'];
  const C=_plibChecks(t).filter(c=>c[3]===k),know=C.every(c=>_plibHas(it,t,c[0])!==null);
  return G[1]===2?['',val]:val?[off||!know?'':'ok',val]:['',know?C.length?'':'Not needed':'Not known'];
}
const _PLIB_ICO={ok:'\u2713',need:'!',bad:'!',sug:'?',draft:'\u2022'};
function _plibRail(it,v,S){
  const isNew=it.id==='new',cur=_plibPt();let head='';
  return _plibGrps(isNew).map(([k,imp,l])=>{
    const [c,x]=_plibGrpSay(it,k,v,S),h=isNew&&(k==='name'||k==='sizes')?'To create it':['Less important','Important',''][imp],t=h===head?'':h?`<h3>${h}</h3>`:'<hr>';head=h;
    return`${t}<a id="plib-pt-${k}" data-pt="${k}" class="${c}" href="${_plibEsc(_plibHref(...isNew?['new']:['p',it.id],k))}"${k===cur?' aria-current="page"':''} title="${_plibEsc(l+(x?': '+x:''))}"><i aria-hidden="true">${_PLIB_ICO[c]||''}</i><span>${l}</span><b>${_plibEsc(x)}</b></a>`;}).join('');
}
// After a key press: the marks and the list follow, without drawing any field again.
function _plibMarkNow(){
  const it=_plibCur(),b=document.getElementById('plib-fn');if(!it)return;if(b)b.textContent='Save and next';
  const v=_plibView(it),S=_plibMarks(it,v),nav=document.getElementById('plib-pt'),h=nav?_plibRail(it,v,S):'';if(nav&&nav._h!==h){nav._h=h;nav.innerHTML=h;}
  document.querySelectorAll('#plib-body [data-g]').forEach(e=>{const [s,t]=S[e.dataset.g]||['',''],m=e.querySelector('em');if(e.dataset.s!==s)e.dataset.s=s;if(m&&m.textContent!==t)m.textContent=t;});
}
// Open the group of a field, and put the cursor in the field.
function _plibSpot(f){
  const k=_plibFieldGrp(f);if(_plibPt()!==k)_plibPtGo(k);
  const L=[...document.querySelectorAll('#plib-body [data-g]')].filter(e=>e.dataset.g===f||e.dataset.g.startsWith(f+'.')),e=L.find(x=>x.dataset.s)||L[0];if(!e)return;
  const I=[...e.querySelectorAll('input,select,button')].filter(x=>!x.disabled),i=I.find(x=>/^(text|number)$/.test(x.type)&&!x.value&&!x.dataset.z)||I[0]||e;if(i===e)e.tabIndex=-1;
  i.focus();
}
// A suggestion on screen becomes a typed value when the person presses Save: only that of the group that is open.
function _plibTake(it){
  const v=_plibView(it),all=_plibDrafts(),k=_plib.r.tab==='fill'?_plibGrpFill():_plibPt();
  Object.keys(v.sug).filter(f=>_plibFieldGrp(f)===k).forEach(f=>{const d=all[it.id]=all[it.id]||{};d[f]={b:_plibNow(it,f),v:v[f]};_plibDrKeep();});
}
const _plibSugHere=it=>Object.keys(_plibView(it).sug).some(f=>_plibFieldGrp(f)===_plibPt());
// Where Next goes: the next group that is not finished and was not passed by, then the next product of the list.
const _plibNextGrp=it=>{const L=_plibGrps(it.id==='new').map(g=>g[0]),i=L.indexOf(_plibPt()),seen=_plib.seen.id===it.id?_plib.seen:{},S=_plibStops(it);return[...L.slice(i+1),...L.slice(0,i)].find(k=>S.includes(k)&&!seen[k]);};
const _plibNextOne=it=>{const M=_plibModel(),L=_plib.list||_plibMiss(M).map(i=>i.id),i=L.indexOf(it.id);return[...L.slice(i+1),...L.slice(0,Math.max(i,0))].find(x=>x!==it.id&&M.by.get(x)&&M.by.get(x).miss.length&&M.by.get(x).code);};
async function _plibNextNow(){
  const it=_plibCur();if(!it)return;
  if(it.id!=='new'&&(_plibDrafts()[it.id]||_plibSugHere(it))&&!await _plibSaveNow(false))return;
  if(_plibCur()?.id!==it.id)return;   // the person went somewhere else while it was saving
  const now=_plibCur(),k=_plibNextGrp(now),n=!k&&it.id!=='new'&&_plibNextOne(now);
  if(k)_plibPtGo(k);else if(n)location.hash=_plibHref('p',n);else if(it.id!=='new')location.hash=_plib.back;
}

/* ── the bar at the foot of a product ── */
function _plibBar(){
  const el=document.getElementById('plib-save');if(!el)return;
  if(_plib.r.tab==='p'&&!plibCanEdit()&&typeof _pltKitWant==='function'&&_pltKitWant()){el.hidden=true;return;}   // the kit sheet has its own Save and Undo
  const bk=_plib.r.tab==='products'&&_plib.bk;document.getElementById('plib-ab').hidden=!!bk;
  if(bk){el.hidden=false;_plibPut('plib-save-t',_plibBulkBar());return;}
  const fill=_plib.r.tab==='fill',isNew=_plib.r.tab==='new',it=!fill&&_plibD&&(_plibD.art||_plibD.shop)&&_plibCur(),edit=plibCanEdit(),d=it&&_plibDrafts()[it.id]||{},f=Object.keys(d);
  el.hidden=!it||(!edit||_plibNoEdit(it)&&f.includes('trims')?!!_plibTrimStop(it):!!_plibNoEdit(it));if(el.hidden)return;
  const v=_plibView(it,'typed'),G=edit&&!_plibNoEdit(it)?plibGaps(it,v).filter(g=>g.imp):[],must=isNew?_plibNewMust(v):[],wait=isNew||edit&&it.wait,m=_plib.msg&&_plib.msg.code===it.id?_plib.msg:{},left=Object.keys(m.left||{}).filter(x=>d[x]),busy=_plibBusy.has(it.id),up=_plib.up[it.id]>0,B=k=>document.getElementById(k);
  const know=_plibChecks(v).every(c=>!c[2]||_plibHas(it,v,c[0])!==null),n=G.length,sug=edit&&!isNew&&_plibSugHere(it),some=f.length>0||sug,next=edit&&_plibNextGrp(it);
  const go=l=>l.filter(x=>_plibFieldGrp(x)!==_plibPt()).map(x=>`<button data-k="spot" data-v="${x}">Go to ${_PLIB_F[x].toLowerCase()}</button>`).join('');
  const wrong=left.length?`<div class="plib-note bad" role="alert"><b>${m.ok?'The rest is saved. ':''}Not saved: ${_plibFsay(left)}.</b> ${m.ok?'':'Nothing was saved. '}${go(left)}</div>`:'';
  const state=isNew?must.length?`<b>To create it, fill:</b> ${must.map(x=>x.label.toLowerCase()).join(', ')}.`:'<b>You can create it now.</b>':f.length?`<b>Not saved yet:</b> ${_plibFsay(f.filter(x=>x!=='group'||!f.includes('kind')))}.`:sug?'<b>Chosen for you, not saved yet.</b> Check it, then save.':'<b>Nothing is changed.</b>';
  const rest=!isNew&&n&&know?` ${n===1?'1 important detail is':n+' important details are'} missing.`:'';
  const note=isNew||!f.length?'':`${f.includes('trims')?'The trims apply from the next PO. ':''}${f.some(x=>/^(name|images|fabricTypes|work|sizes|active)$/.test(x))?'New PO uses them from the next PO.':''}`;
  _plibPut('plib-save-t',(m.err?`<p class="plib-note bad" role="alert">${_plibEsc(m.err)}</p>`:'')+wrong
    +(m.clash||[]).map((c,i)=>`<div class="plib-note bad" role="alert"><b>${c.by===session.u?'You':_plibEsc(_plibWho(c.by)||'Someone')} changed "${_PLIB_F[c.f]}" while you were editing. Nothing was saved.</b><p>Saved now: ${_plibEsc(_plibSay(c.f,c.theirs))}. Yours: ${_plibEsc(_plibSay(c.f,c.mine))}.</p><button data-k="mine" data-v="${i}">Use mine</button><button data-k="theirs" data-v="${i}">Keep the saved one</button></div>`).join('')
    +`<p class="plib-now">${state}${rest}${up?' A picture is still uploading.':''}${_plibDrBad?' <b>This device could not keep your changes. Save before you leave.</b>':''}${note?` <span class="plib-mute">${note}</span>`:''}</p>`+(isNew?'':_plibScope(it,d,v)));
  const stop=busy||!!(m.clash&&m.clash.length)||isNew&&up,can=wait&&know&&!n&&!must.length;
  B('plib-undo').hidden=!f.length;B('plib-undo').textContent=isNew?'Clear':'Undo';
  B('plib-sv').disabled=stop||!isNew&&!some;B('plib-sv').textContent=busy?'Saving':isNew?'Create product':'Save';
  B('plib-ok').hidden=!can;B('plib-ok').disabled=stop;B('plib-ok').textContent=isNew?'Create and approve':f.length?'Save and approve':'Approve';
  B('plib-nx').hidden=!edit||isNew&&!next;B('plib-nx').disabled=!isNew&&stop;B('plib-nx').textContent=(some&&!isNew?'Save and next':'Next')+(next||isNew?'':' product');
}
const _plibFsay=l=>_plibEsc(l.map(x=>_PLIB_F[x].toLowerCase()).join(', '));
// "All 5 colours" or "Only Navy", when a detail that the colours share is about to be saved. d: the draft, v: with it.
function _plibScope(it,d,v){
  const fam=_plibFam(it),t=Object.assign({},d);Object.keys(_plibView(it).sug).filter(f=>_plibFieldGrp(f)===(_plib.r.tab==='fill'?_plibGrpFill():_plibPt())).forEach(f=>{t[f]={b:null,v:_plibView(it)[f]};});
  const f=Object.keys(t);if(fam.length<2||!f.some(_plibShared)&&_plib.r.tab!=='fill')return'';
  const one=_plib.one.has(it.id),keep=one?[]:_plibSpread(it,t).keep,own=f.filter(x=>!_plibShared(x));
  return`<div class="plib-sc"><span class="plib-seg" role="group" aria-label="Which colours"><button data-k="all" aria-pressed="${!one}">All ${fam.length} colours</button><button data-k="one" aria-pressed="${one}">Only ${_plibEsc(_plibColour(it))}</button></span><span class="plib-mute">${one?'The other colours stay as they are.':keep.length?keep.map(([c,l])=>`${_plibEsc(c)} keeps its own ${_plibFsay(l)}.`).join(' '):''}${own.length&&!one?` The ${_plibFsay(own)} is only for ${_plibEsc(_plibColour(it))}.`:''}</span></div>`;
}

/* ── the page of one product. Each data-p part is drawn again only when it changes. A field is a data-g element: _plibMarkNow keeps its mark right while the person types ── */
const _plibBox=(k,t,b,c)=>`<section class="plib-box ${c||''}" data-p="${k}"><h2>${t}</h2>${b}</section>`;
// The pieces that every group is made of. size: the size to mark in the barcodes.
function _plibX(M,it,size){
  const v=_plibView(it),S=_plibMarks(it,v),off=_plibNoEdit(it),X={M,it,v,S,off,isNew:it.id==='new',size,dis:off?' disabled':'',pic:v.images[0]||it.s&&it.s.img||''};
  // A field with its label and its mark. el: label for one input, div for several
  X.field=(g,label,body,c,el)=>`<${el||'div'} class="plib-f ${c||''}" data-g="${_plibEsc(g)}" data-s="${(S[g]||[''])[0]}"${el?'':` role="group" aria-label="${label}"`}><span>${label}<em>${_plibEsc((S[g]||['',''])[1])}</em></span>${body}</${el||'div'}>`;
  X.inp=(e,label,val,more,c)=>X.field(e,label,`<input id="plib-e-${e}" data-e="${e}" value="${_plibEsc(val==null?'':val)}" autocomplete="off"${more||''}${X.dis}>`,c,'label');
  X.tick=(e,i,z,label,on)=>`<label class="plib-ck"><input type="checkbox" id="plib-e-${e}-${_plibEsc(i)}" data-e="${e}" data-i="${_plibEsc(i)}" data-z="${z}"${on?' checked':''}${X.dis}><span>${_plibEsc(label)}</span></label>`;
  X.file=(f,label,more)=>{const up=_plib.up[it.id];return off?'':`<label class="plib-up${up?' off':''}"><input type="file" id="plib-up-${f}" data-up="${f}" accept="${_PLIB_PIC.join()}"${more||''}${up?' disabled':''}><span>${up?'Uploading':label}</span></label>`;};
  X.all=(g,body)=>`<div data-g="${g}" data-s="${(S[g]||[''])[0]}" class="plib-all">${S[g]&&S[g][0]==='bad'?`<em>${_plibEsc(S[g][1])}</em>`:'<em hidden></em>'}${body}</div>`;   // a group that is one detail: its title is the label
  return X;
}
function _plibProduct(M,id,at){   // at: a group, or a size
  const isNew=id==='new',it=_plibGet(id),D=_plibD;
  if(!it)return`<p class="plib-empty">${!D.art||!D.shop?'This product is not in what has loaded so far.':'There is no product with the code '+_plibEsc(id)+'.'} <a href="#library">See all products</a></p>`;
  if(isNew&&!D.art)return'<p class="plib-empty">The products have not loaded, so a new one cannot be made now. Press Refresh.</p>';
  const k=_plibPt(),X=_plibX(M,it,at),{v,S,off}=X,{s,a}=it,G=_plibGrps(isNew),n=G.findIndex(g=>g[0]===k),g=G[n]||_plibGrp('name');
  const tags=isNew?'':`${it.ret||it.group===_PLIB_OLD||!D.art?_plibState(it):''}${plibApproved(a)?_plibTag('Approved by '+_plibWho(a.approved.by),'ok'):it.wait?_plibTag('Not approved yet'):''}${s?s.status==='active'?_plibTag('On Shopify'):_plibTag('Shopify: '+s.status):_plibTag(D.shop?'Not on Shopify':'Shopify not loaded')}${!a&&it.code&&D.art?_plibTag('Only on Shopify','warn'):''}`;
  const two=it.two&&k==='name'?`<div class="plib-note warn"><b>Two names use this code.</b> ${it.two.map(n=>`${n[0]}: "${_plibEsc(n[1])}"`).join('. ')}. Fine if it is only a new name. If not, one of them needs its own code.</div>`:'';
  return`<article class="plib-one"><div class="plib-rail"><header class="plib-hd" data-p="head">${_plibPic({code:it.code,img:X.pic},160,isNew&&'New')}<div><h2>${_plibEsc(isNew?_plibNewName(v)||'New product':it.name)}</h2><p><span class="plib-cd">${isNew?_plibNewCode(v)||'Choose a category to see the code':it.code?_plibEsc(it.code):'No code yet'}</span>${it.two?_plibTag('Two names','warn'):''}${tags}</p></div></header>
    <button id="plib-gl" data-k="groups" data-p="now" aria-expanded="${!!_plib.gl}"><b>${g[2]}</b><span>${n+1} of ${G.length}</span></button><nav id="plib-pt" class="plib-pt" data-p="tabs" aria-label="Details of this product">${_plibRail(it,v,S)}</nav></div>
    <div class="plib-pan" id="plib-pan" tabindex="-1"><section data-p="pan" class="plib-g" data-gk="${k}" aria-labelledby="plib-qh"><h2 id="plib-qh">${g[3]}</h2>${off?`<div class="plib-note">${off}${it.code?'':_plibGiveHtml(it)}</div>`:''}${isNew&&k==='name'?_plibNewFam(M,v):two}${_PLIB_PTS[k](X)}</section></div></article>`;
}
const _PLIB_PTS={
  pic:({it,v,off,isNew,file,all,pic})=>all('images',`<div class="plib-pics">${_plibPic({code:it.code,img:pic},900,isNew?'No picture yet':'')}<div>${v.images.length?`<ul class="plib-ul">${v.images.map((u,i)=>`<li>${_plibPic({code:'',img:u},120)}${i?`<button data-k="first" data-v="${i}">Make first</button>`:'<span class="plib-mute">First picture</span>'}<button data-k="nopic" data-v="${i}" aria-label="Remove picture ${i+1}">Remove</button></li>`).join('')}</ul>`:pic?`<p class="plib-mute">This picture is from Shopify.${off?'':' One you add here is shown before it.'}</p>`:''}${file('images','Add pictures',' multiple')}</div></div>`),
  name(X){
    const {it,v,off,isNew,dis,inp,field}=X;
    return`<div class="plib-form nm">${inp('name','Name',v.name,' maxlength="160"')}${isNew||off&&!v.name?'<i></i>':field('active','Status',`<select id="plib-e-active" data-e="active"${dis}><option value="1">In use</option><option value="0"${v.active?'':' selected'}>Retired</option></select>`,'','label')}${field('kind','Category',_plibKindPick(it,v,isNew,dis),'w')}
      ${_PLIB_PTS.colour(X)}${field('hex','Colour marker',`<span class="plib-hex"><input type="color" id="plib-e-hex" data-e="hex"${v.hex?'':' data-none="1"'} value="${/^#[0-9a-f]{6}$/i.test(v.hex)?v.hex:'#cccccc'}"${dis}><i>Not chosen yet</i></span>`,'','label')}${_plibOpts('colour',X)}</div>`;
  },
  colour:X=>X.field('colour','Colour',`<input id="plib-e-colour" data-e="colour" aria-label="Colour" value="${_plibEsc(X.v.colour)}" placeholder="Type it, or press one below" autocomplete="off" maxlength="60"${X.dis}>`),
  fab:X=>X.all('fabricTypes',_plibFabPick(X)),
  sizes({it,v,off,isNew,tick,all}){
    const zs=it.group===_PLIB_OLD||off?[]:v.kind==='Headwear'?['One size']:_PLIB_MADE.filter(z=>z!=='One size'&&(_PLIB_SIZES.indexOf(z)>1&&_PLIB_SIZES.indexOf(z)<8||v.sizes.includes(z)));
    return all('sizes',zs.length?`${_plibOpts('sizes',arguments[0])}<h3>Or tick them one by one</h3><div class="plib-cks big">${[...zs,...v.sizes.filter(z=>!zs.includes(z)&&_PLIB_MADE.includes(z))].map(z=>tick('sizes',z,'on',z,v.sizes.includes(z))).join('')}</div><p class="plib-mute">${isNew?'Each size gets its own barcode by itself: the code and the size.':'A size that is switched off keeps its pieces and its barcode.'}</p>`:`<b>${_plibEsc(v.sizes.join(' '))||'No sizes known yet'}</b>`);
  },
  work:X=>X.all('work',_plibWorkPick(X)),
  chart({it,v,off,dis,file,all}){
    const sizes=_plibChartSizes(it,v),ch=v.sizeChart||{img:'',rows:[]};
    return all('sizeChart',`${_plibImg(ch.img,900)?`<figure class="plib-chp"><a href="${_plibEsc(ch.img)}" target="_blank" rel="noopener"><img src="${_plibEsc(_plibImg(ch.img,900))}" alt="Size chart" loading="lazy"></a>${off?'':'<button data-k="nochart">Remove the picture</button>'}</figure>`:''}
        ${ch.rows.length?`<div class="plib-tw"><table class="plib-t plib-ch"><thead><tr><th>Measure</th>${sizes.map(z=>`<th>${_plibEsc(z)}</th>`).join('')}<td></td></tr></thead><tbody>${ch.rows.map((r,i)=>`<tr><th><input id="plib-e-c${i}" data-e="sizeChart" data-i="${i}" aria-label="Measure ${i+1}" placeholder="Chest" value="${_plibEsc(r.m)}" maxlength="40"${dis}></th>${sizes.map((z,j)=>`<td><input id="plib-e-c${i}-${j}" data-e="sizeChart" data-i="${i}" data-z="${_plibEsc(z)}" inputmode="decimal" aria-label="${_plibEsc(r.m||'Measure '+(i+1))}, ${_plibEsc(z)}" value="${_plibEsc(r.v[z]||'')}" maxlength="12"${dis}></td>`).join('')}<td>${off?'':`<button data-k="norow" data-v="${i}" aria-label="Remove ${_plibEsc(r.m||'this measure')}">&times;</button>`}</td></tr>`).join('')}</tbody></table></div>`:ch.img?'':`<p class="plib-mute">${_plibCap(v)?'A cap needs no size chart.':'Type the measures, paste them from a sheet, or upload a picture.'}</p>`}
        <div class="plib-acts">${off?'':'<button data-k="row">Add a measure</button>'}${file('sizeChart',ch.img?'Change the picture':'Upload a picture')}</div>${ch.rows.length?'<p class="plib-mute">You can paste rows copied from a sheet into any box.</p>':''}`);
  },
  trims:({it,v,all})=>all('trims',_plibTrimBox(it,v)),
  season(X){
    const {it,v,off,inp,tick,field}=X,lead=_plibLead(it,v);
    return`${field('seasons','Season',`${_plibOpts('seasons',X)}<div class="plib-cks big">${_plibSeasons().map(x=>tick('seasons',x.id,'on',x.name,v.seasons.includes(x.id))).join('')}</div>${_plibFromSay(v,'seasons')||`<p class="plib-mute">${v.seasons.length&&v.seasons.length<_plibSeasons().length?'For now this means '+_plibEsc(_plibSeaNow(v.seasons))+'.':!v.seasons.length&&it.old?'Old mark: '+_PLIB_OLDMARK[it.old]+'. Choose the new seasons.':'All four means all year.'}</p>`}`)}
      ${_plib.r.tab==='fill'?'':`<div class="plib-lead">${inp('leadDays','Making time, days',v.leadDays,` type="number" inputmode="numeric" min="1" max="365" placeholder="${lead.auto}"`)}<p class="plib-mute">${v.leadDays?`Typed by you. Empty it to use ${lead.auto} days (${lead.why}).`:`Now ${lead.auto} days: ${lead.why}. ${off?'':'Type a number to use your own.'}`}</p></div>`}`;
  },
  tags:({it,v,dis,tick,field})=>_plibTagBox(it,v,dis,tick,field),
  bars({M,it,size,all}){
    const main=z=>(it.v[z]||[])[0]||{},prices=[...new Set(Object.values(it.v).flat().map(x=>x.price).filter(Boolean))].sort((x,y)=>x-y);
    return`<dl class="plib-facts">${[['Price',prices.length?'Rs '+prices.map(_plibNum).join(' to '):'Not known'],['Pieces in Shopify',_plibNum(it.pieces)],['Sold in 28 days',_plibNum(it.sold)]].map(([x,y])=>`<div><dt>${x}</dt><dd>${y}</dd></div>`).join('')}</dl>
      ${all('bars',it.sizes.length?`<div class="plib-tw"><table class="plib-t"><thead><tr><th>Size</th><th class="n">Pieces</th><th>Barcode</th><th>Status</th></tr></thead><tbody>${it.sizes.map(z=>{const b=_plibBar1(it,z,M.bars),m=main(z);return`<tr${z===size?' class="on" aria-current="true"':''}><th scope="row">${_plibEsc(z)}</th><td class="n">${_plibNum(it.stock?it.stock[z]||0:null)}</td><td class="plib-mono">${_plibEsc(b.code||'')}</td><td>${_plibTag(b.text,b.ok?'ok':b.text==='Not known yet'?'':'warn')}${m.also?' '+_plibTag((m.also.length+1)+' items on this size','warn'):''}${it.made.includes(z)?'':' '+_plibTag('Not made now')}${b.old?`<small class="plib-mute">Old barcode ${_plibEsc(b.old)} still opens it.</small>`:''}</td></tr>`;}).join('')}</tbody></table></div>`:'<p class="plib-mute">No sizes known yet.</p>')}<p class="plib-mute">Price, pieces and barcodes are changed in Shopify, not here.</p>`;
  },
  past({it}){
    const open=it.pos.filter(p=>porStageOf(p)!=='completed'),names=[it.name,...(it.two||[]).map(n=>n[1])],log=_plibLogs(it).reverse();
    return`<h3>Open POs</h3>${open.length?`<ul class="plib-ul">${open.map(p=>`<li><a href="#po=${encodeURIComponent(p.id||p.fbKey)}">${_plibEsc(p.id||p.fbKey)}</a><span>${_plibEsc(porStageLabel(porStageOf(p),p))}${names.some(n=>_plibSame(n,p.name))&&!it.two?'':`, "${_plibEsc(p.name)}"`}</span><b>${_plibWords(phPoUnits(p).units||0,'piece')}</b></li>`).join('')}</ul>`:`<p class="plib-mute">${_plibPosOk()?'No PO is open for it.':'POs have not loaded.'}</p>`}
      <h3>Changes</h3>${log.length?`<ul class="plib-ul">${log.slice(0,_PLIB_PAGE).map(l=>_plibLog(l)).join('')}</ul>${log.length>_PLIB_PAGE?`<p class="plib-mute">The last ${_PLIB_PAGE} of ${log.length}.</p>`:''}`:'<p class="plib-mute">Nothing was changed here yet.</p>'}`;
  },
  fam:({M,it,off})=>it.code?_plibColours(M,it,off):'<p class="plib-mute">This product needs a code first.</p>'
};
const _plibLog=(l,it)=>`<li class="plib-log">${it?`<a href="${_plibHref('p',it.id)}">${_plibEsc(it.name)}</a>`:''}<span><b>${l.f==='approved'||l.f==='new'?'':(_PLIB_F[l.f]||_plibEsc(l.f))+': '}</b>${l.f==='new'?'Added to the product list':l.f==='approved'?_plibEsc(l.to):`${_plibEsc(l.from)} <i>to</i> <b>${_plibEsc(l.to)}</b>`}</span><small>${_plibEsc(_plibWho(l.by))}, ${_plibWhen(Date.parse(l.at))}</small></li>`;

/* ── making time: days typed on the product, else its last 3 finished POs, else the rule. Only POs of this product by name (it.mine) ── */
// A PO of the new flow (flow:2) saves releasedAt when it starts and stages.qc.doneAt in the same write that completes it.
// What its tags say about the decoration. "Printed", and decorated by sublimation only: that is the sublimation job, not a second one.
const plibPrintTags=(design,method)=>{const m=[].concat(method||[]),sub=m.includes('Sublimation');return{printing:design.includes('Printed')&&!(sub&&m.length===1),sublimation:sub};};
function _plibLead(it,v){
  const des=[].concat(v['tags.design']||[]),dyed=[].concat(v['tags.washed']||[]).includes('Garment dye');   // no answer on extra work: its tags say what it needs, as in the counts of New PO and Inventory Intel (js/stock-plan-data.js)
  const tag=!v.work&&!_plibCap(it),w=v.work||(tag?{...plibPrintTags(des,v['tags.method']),embroidery:des.includes('Embroidered')||des.includes('Patches'),dye:dyed}:{}),add=_PLIB_WORK.filter(k=>w[k[0]]),rule=_PLIB_DAYS+add.reduce((n,k)=>n+k[3],0);
  const done=it.mine.filter(p=>p.flow===2&&p.poType!=='sample'&&porStageOf(p)==='completed').map(p=>[porMs(p.releasedAt),porMs(p.stages&&p.stages.qc&&p.stages.qc.doneAt),p.id||p.fbKey]).filter(x=>x[0]&&x[1]>=x[0]).sort((x,y)=>y[1]-x[1]).slice(0,3);
  const avg=done.length===3?Math.max(1,Math.round(done.reduce((n,x)=>n+(x[1]-x[0])/86400000,0)/3)):0;
  const auto=avg||rule,why=avg?'the average of '+done.map(x=>x[2]).join(', '):`the usual ${_PLIB_DAYS} days${add.map(k=>`, ${k[3]} more for ${k[1].toLowerCase()}`).join('')}${tag&&add.length?', as its tags say':''}`;
  return{auto,why,days:v.leadDays||auto,from:v.leadDays?'Typed on the product':avg?'Last 3 finished POs':'The rule'};
}

/* ── the tabs. One row for each product ── */
const _plibRow=(it,cells,pre,to)=>`<li>${pre||''}<a class="plib-who" href="${_plibHref('p',it.id,...to?[to]:[])}">${_plibPic(it,120)}<span><b>${_plibEsc(it.name)}</b><small>${_plibEsc(it.code)}${it.sold===null||!plibCanEdit()?'':', '+_plibNum(it.sold)+' sold in 28 days'}</small></span></a>${cells}</li>`;
const _plibMore=L=>L.length>_plib.n?`<p class="plib-more"><button data-k="more">Show ${Math.min(_PLIB_PAGE,L.length-_plib.n)} more</button><span class="plib-mute">${_plib.n} of ${_plibNum(L.length)}</span></p>`:'';
const _plibCanTick=it=>!it.two&&!_plibDrafts()[it.id]&&!_plibNeed(it,_plibView(it)).length;
const _plibTicked=M=>_plibToApprove(M).filter(i=>_plib.tick.has(i.id)&&_plibCanTick(i)).map(i=>i.id);   // a product with typed changes, or without what it needs, is not approved by an old tick
const _plibToApprove=M=>{const p=it=>it.po.fab||it.po.work?0:1;return _plibBest(M.items.filter(i=>i.wait)).sort((a,b)=>p(a)-p(b));};
function _plibApprove(M){
  const L=_plibToApprove(M),n=_plibTicked(M).length,ready=L.filter(_plibCanTick).length;
  if(!L.length)return'<p class="plib-empty">Nothing is waiting for approval.</p>';
  return`<p class="plib-mute plib-say">The fabric type and extra work come from the last PO of the same product. Check them, then approve. They are saved on the product, and New PO fills them in.</p>
    <div class="plib-bar"><b>${_plibWords(L.length,'product')} waiting, ${_plibNum(ready)} ready to approve</b>${n?`<button class="key" data-k="okmany"${n>_PLIB_MAX||_plibBusy.size?' disabled':''}>Approve ${n} ticked</button><button data-k="untick">Clear the ticks</button>${n>_PLIB_MAX?`<span class="plib-from">At most ${_PLIB_MAX} together.</span>`:''}`:ready?`<button data-k="tick">Tick the first ${Math.min(ready,_PLIB_MAX)}</button>`:''}</div>
    ${(_plib.failed||[]).length?`<div class="plib-note bad" role="alert"><b>Not approved:</b> ${_plib.failed.map(_plibEsc).join(' ')}</div>`:''}
    <ol class="plib-rows ap">${L.slice(0,_plib.n).map(it=>{
      const v=_plibView(it),need=_plibNeed(it,v),ok=_plibCanTick(it),src=x=>x?`<small class="plib-from">From ${_plibEsc(x)}</small>`:'';
      return _plibRow(it,`<span class="c" data-h="Fabric type">${v.fabricTypes.length?_plibEsc(v.fabricTypes.join(', '))+src(v.sug.fabricTypes):'<span class="plib-mute">Not known</span>'}</span><span class="c" data-h="Extra work">${v.work?_plibEsc(_plibWorkText(v.work))+src(v.sug.work):'<span class="plib-mute">Not known</span>'}</span>
        <span class="plib-acts">${ok?`<button data-k="ok" data-v="${_plibEsc(it.id)}"${_plibBusy.has(it.id)?' disabled aria-busy="true"':''} aria-label="Approve ${_plibEsc(it.name)}">Approve</button>`:`<small class="plib-mute">${it.two?'Two names on this code. Open it first.':need.length?'Add '+_plibEsc(need.join(', ')):'Has changes that are not saved.'}</small>`}<a class="btn2" href="${_plibHref('p',it.id)}" aria-label="Open ${_plibEsc(it.name)}">Open</a></span>`,
        `<label class="plib-tk"><input type="checkbox" id="plib-t-${_plibEsc(it.id)}" data-t="${_plibEsc(it.id)}" aria-label="Tick ${_plibEsc(it.name)}"${ok&&_plib.tick.has(it.id)?' checked':''}${ok?'':' disabled'}></label>`);}).join('')}</ol>${_plibMore(L)}`;
}
function _plibTime(M){
  const L=_plibBest(M.items.filter(i=>i.code&&!i.ret&&i.group!==_PLIB_OLD));
  return`<p class="plib-mute plib-say">The days from the start of a PO until QC has finished it. The number typed on the product is used first, then the average of its last 3 finished POs, then the rule: ${_PLIB_DAYS} days, ${_PLIB_WORK.map(k=>`${k[3]} more for ${k[1].toLowerCase()}`).join(', ')}. Open a product to type your own.</p>
    <ol class="plib-rows">${L.slice(0,_plib.n).map(it=>{const l=_plibLead(it,_plibView(it));return _plibRow(it,`<b class="c">${_plibWords(l.days,'day')}</b><span class="c">${l.from}<small class="plib-mute">${l.from==='The rule'||l.from[0]==='L'?_plibEsc(l.why[0].toUpperCase()+l.why.slice(1)):`It would be ${l.auto}: ${_plibEsc(l.why)}`}</small></span>`);}).join('')}</ol>${_plibMore(L)}`;
}
function _plibChanges(M){
  const all=M.items.flatMap(it=>_plibLogs(it).map(l=>[l,it])),who=[...new Set([..._PLIB_USERS,...all.map(x=>x[0].by)])],L=all.filter(x=>!_plib.who||x[0].by===_plib.who).reverse().sort((a,b)=>a[0].at<b[0].at?1:a[0].at>b[0].at?-1:0);
  return`<div class="plib-bar"><select id="plib-who" data-who="1" aria-label="Who changed it"><option value="">Everyone</option>${who.map(u=>`<option value="${_plibEsc(u)}"${_plib.who===u?' selected':''}>${_plibEsc(_plibWho(u))}</option>`).join('')}</select><span class="plib-mute" role="status">${_plibWords(L.length,'change')}, newest first. Only what was saved in the Product Library is here, and trims changed in the Store.</span></div>
    ${L.length?`<div class="plib-box"><ul class="plib-ul">${L.slice(0,_plib.n).map(x=>_plibLog(...x)).join('')}</ul></div>${_plibMore(L)}`:'<p class="plib-empty">No changes yet.</p>'}`;
}

/* ── seasons: a chain, each ends the day before the next starts. A season that passes the new year has both years in its name ── */
function _plibSeasonAt(ms){
  const L=[..._plibSeasons()].sort((a,b)=>a.start<b.start?-1:1),day=_plibDay(ms),y=Number(day.slice(0,4));
  const at=(i,y)=>{const s=L[i],j=(i+1)%L.length,ny=j?y:y+1,to=new Date(Date.parse(ny+'-'+L[j].start)-86400000).toISOString().slice(0,10);return{id:s.id,from:y+'-'+s.start,to,name:s.name+' '+y+(to.slice(0,4)>y?'/'+String(y+1).slice(2):''),next:()=>at(j,ny)};};
  const i=L.filter(s=>s.start<=day.slice(5)).length-1;
  return i<0?at(L.length-1,y-1):at(i,y);
}
// Which year a mark means now: the season that runs, or the next one of that name.
function _plibSeaNow(ids){const out=[];let s=_plibSeasonAt(Date.now());_plibSeasons().forEach(()=>{if(ids.includes(s.id))out.push(s.name);s=s.next();});return out.join(', ');}
const _plibMonths=['January','February','March','April','May','June','July','August','September','October','November','December'];
const _plibSeasonForm=()=>_plibSeasons().map(s=>({id:s.id,name:s.name,m:s.start.slice(0,2),d:String(Number(s.start.slice(3)))}));
function _plibSeasonsTab(){
  const M=_plibModel(),now=Date.now(),d=x=>new Date(x).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}),days=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/86400000),use=M.items.filter(i=>!i.ret);
  const link=(k,w)=>{const n=use.filter(i=>i.f.season.includes(k)).length;return`<a href="${_plibTo('use',{season:[k]})}">${_plibD.art?_plibWords(n,'product')+' '+w:'Products not loaded'}</a>`;},today=_plibDay(now),own=session.u==='afnan'||session.u==='ammar';
  const L=[];let s=_plibSeasonAt(now);_plibSeasons().forEach(()=>{L.push(s);s=s.next();});
  const f=_plib.sf||_plibSeasonForm();
  return`<div class="plib-seas">${L.map((s,i)=>{const left=days(s.to,today);return`<section class="plib-box${i?'':' now'}"><p class="plib-mute">${i?i===1?'Next season':'After that':'Season now'}</p><h2>${_plibEsc(s.name)}</h2><p>${d(s.from)} to ${d(s.to)}</p><p class="plib-mute">${i?'Starts in '+_plibWords(days(s.from,today),'day'):left?_plibWords(left,'day')+' left':'Ends today'}</p>${link(s.id,'marked')}</section>`;}).join('')}</div>
    <p class="plib-say">${link('all','for all year')}, ${link('-','not marked yet')}. <span class="plib-mute">When one season ends the next one starts by itself. A product can be in several seasons, and an all year product counts in each.</span></p>
    <section class="plib-box plib-sf"><h2>Names and start dates</h2><p class="plib-mute">Each season ends the day before the next one starts, so there is never a gap.${own?'':' Afnan and Ammar can change these.'}</p>
    ${f.map((s,i)=>`<div class="plib-sr"><input id="plib-s-n${i}" data-sf="name" data-i="${i}" aria-label="Name of season ${i+1}" value="${_plibEsc(s.name)}" maxlength="20"${own?'':' disabled'}><span>starts on</span><input id="plib-s-d${i}" data-sf="d" data-i="${i}" inputmode="numeric" aria-label="Start day of season ${i+1}" value="${_plibEsc(s.d)}" maxlength="2"${own?'':' disabled'}><select id="plib-s-m${i}" data-sf="m" data-i="${i}" aria-label="Start month of season ${i+1}"${own?'':' disabled'}>${_plibMonths.map((m,j)=>{const k=String(j+1).padStart(2,'0');return`<option value="${k}"${k===s.m?' selected':''}>${m}</option>`;}).join('')}</select></div>`).join('')}
    ${_plib.sErr?`<p class="plib-note bad" role="alert">${_plibEsc(_plib.sErr)}</p>`:''}${own?`<div class="plib-acts"><button class="key" data-k="seasons"${_plibBusy.has('product_seasons')?' disabled':''}>Save seasons</button><button data-k="noseasons">Undo</button></div>`:''}</section>`;
}
function _plibSeasonList(f){   // the list to save, or a text that says what is wrong
  const L=f.map(s=>({id:s.id,name:s.name.trim(),start:s.m+'-'+String(s.d).trim().padStart(2,'0')}));
  const bad=L.find(s=>{const t=Date.parse('2027-'+s.start);return!/^\d\d-\d\d$/.test(s.start)||isNaN(t)||new Date(t).toISOString().slice(5,10)!==s.start;});
  if(L.some(s=>!s.name)||new Set(L.map(s=>s.name.toLowerCase())).size<L.length)return'Each season needs its own name.';
  if(bad)return`The start day of ${bad.name} is not a date.`;
  if(L.filter((s,i)=>L[(i+1)%L.length].start<=s.start).length!==1)return'The seasons must start one after the other, in this order, each on its own day.';
  return L;
}
// One settings document, by an owner. part = its place in the loaded data. Gives '' when saved, else what went wrong.
async function _plibSetting(id,part,data){
  const was=_plibD[part]&&_plibD[part].at||'',at=new Date().toISOString();
  if(session.u!=='afnan'&&session.u!=='ammar')return'Only Afnan and Ammar can change this.';
  if(!_plibD[part])return'The saved list has not loaded. Press Refresh first.';
  if(navigator.onLine===false)return'No connection. Nothing was saved.';
  if(_plibBusy.has(id))return'It is already being saved.';
  _plibBusy.add(id);_plibPaint();
  try{
    await runTransaction(db,async tx=>{
      const ref=doc(db,'settings',id),s=await tx.get(ref);
      if((s.exists()?s.data().updatedAt:'')!==was)throw new Error('changed');
      tx.set(ref,Object.assign({},data,{updatedAt:at,updatedBy:session.u}));
    });
    _plibD[part]=Object.assign({},data,{at});_plibM=null;_plibKeep();return'';
  }catch(e){return e.message==='changed'?'Someone changed this meanwhile. Press Refresh, then change it again.':'It could not be saved. What you typed is still here.';}
  finally{_plibBusy.delete(id);}
}
async function _plibSaveSeasons(){
  const L=_plibSeasonList(_plib.sf||_plibSeasonForm());
  _plib.sErr=typeof L==='string'?L:await _plibSetting('product_seasons','sea',{list:L});
  if(!_plib.sErr){_plib.sf=null;showToast('Seasons saved.');}
  _plibPaint();
}

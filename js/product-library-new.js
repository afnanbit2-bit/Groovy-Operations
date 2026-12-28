/* product-library-new.js: the Product Library, making things (loads after js/product-library.js and js/product-library-edit.js).
   The one place that gives codes, the New product page, the colours of one product, changing several products, and the tags.
   Nothing here writes by itself: products go through _plibWrite, the tag list through _plibSetting (both in js/product-library-edit.js). */

/* ── codes ── */
// The next allowed number of each code letters: the ones before are used or promised (docs/claude/product-library.md)
const _PLIB_FLOOR={GB:28,GS:31,GP:105,GTT:12,GJ:12,GBT:25,GH:69,GSH:5,GHZ:23,GO:4,GD:16,GC:19,GST:77,GSO:17,GJO:3,GCO:9,GHW:15,CJ:4,CB:4,CP:19,CS:3,CH:17,CD:3,CC:5,AP:25,ATT:4,AD:6,AST:18,ASO:3,AH:8,AJ:6};
// Promised codes that are not in every list yet. Each goes only to the product with this name.
const _PLIB_HELD={'Trying Times':'GBT021','Keep Keeping It Positive':'GBT022','Anxiety Prime':'GBT023','Kinder Planet':'GBT024','The Best Is Yet To Come':'GP104','Ash Grey VII Cargo':'GC018','Colorblock Hoodie':'GH068'};
const _PLIB_TU_OK=false;   // "Give it a code" stays off until we know how TU, the other stock tool, finds a product
const _PLIB_MADE=[..._PLIB_SIZES,'One size'];   // never waist sizes
const _plibKey=s=>(String(s).toLowerCase().match(/[a-z0-9]+/g)||[]).filter(w=>!_PLIB_PLAIN.has(w)).join(' ');
const _plibHeldFor=name=>Object.entries(_PLIB_HELD).filter(([n])=>_plibKey(n)===_plibKey(name)).map(x=>x[1])[0]||'';
// Is this code kept for something else? GS16 and GS016-T count as GS016.
const plibHeld=(c,name)=>{const m=/^([A-Z]+)0*(\d+)/.exec(c),n=m&&Number(m[2]),code=m?_plibPad(m[1],n):c;return m&&m[1]==='GS'&&n>15&&n<31||Object.values(_PLIB_HELD).includes(code)&&_plibHeldFor(name)!==code;};
const _plibPad=(pre,n)=>pre+String(n).padStart(3,'0');
// The counters of the code letters (tac_categories), read when a category is chosen: another device may have used later numbers than the lists here show.
const _plibCnt={};   // {letters:{n, at, run, ok}}
function _plibCount(pre){   // gives a promise that ends when the counter is here, or could not be read
  const old=_plibCnt[pre]||{};if(!pre)return;if(old.run||Date.now()-old.at<60000)return old.p;
  const c=_plibCnt[pre]={n:old.n||0,ok:!!old.ok,at:Date.now(),run:true};
  return c.p=_plibDoc('tac_categories',pre).then(r=>{c.n=r&&r.nextNumber||0;c.ok=true;},e=>{console.warn('[library] counter:',e);}).then(()=>{c.run=false;_plibPaint();});
}
/* The next number of these code letters: 1 + the highest one in every list the app holds. miss names the lists that have not loaded. */
function plibNextCode(pre){
  const D=_plibD||{},all=[],miss=[],add=(name,ok,list)=>{if(!ok)miss.push(name);all.push(...list||[]);};
  add('the products',D.art,Object.keys(D.art||{}));
  add('the Shopify copy',D.shop,Object.entries(D.shop||{}).flatMap(([c,s])=>[c,...Object.values(s.v||{}).map(x=>x.barcode)]));
  add('the old product list',typeof _productsLoaded==='undefined'||_productsLoaded,getProductCatalog().map(p=>p.code));
  add('the POs',_plibPosOk(),_plibPOs().map(p=>p.code));
  all.push(...Object.keys(D.trims||{}));   // a code that has trims is used
  let n=Math.max(_PLIB_FLOOR[pre]||1,(_plibCnt[pre]||{}).n||0);
  all.forEach(c=>{c=String(c||'').trim().toUpperCase();if(!c.startsWith(pre))return;const m=/^(\d{1,5})(?:-|$)/.exec(c.slice(pre.length));if(m)n=Math.max(n,Number(m[1])+1);});
  return{n,code:_plibPad(pre,n),miss};
}
/* The final code, inside the save. It reads the counter and steps past any code that a record already has, so two people at once get two codes:
   the second save sees the first one's record and runs again. */
async function plibFreeCode(tx,pre){
  if(typeof _posLoadFailed!=='undefined'&&(_posLoadFailed||[]).includes('pos'))throw _plibStop('The POs could not be loaded, so a used code could be given twice. Reload the app first.');
  const s=await tx.get(doc(db,'tac_categories',pre)),cat=s.exists()?s.data():null;
  for(let n=Math.max(plibNextCode(pre).n,cat&&cat.nextNumber||0),i=0;i<100;n++,i++){
    const code=_plibPad(pre,n),got=await Promise.all(['articles','products','shopify_articles'].map(col=>tx.get(doc(db,col,code))));
    if(!got.some(x=>x.exists()))return{n,code,cat};
  }
  throw _plibStop('No free code was found. Nothing was saved.');
}
// The code letters of a new product, from its category, and for some its style or "Basic or printed".
function _plibLetters(v){
  const L=_PLIB_KINDS.filter(k=>k[1]===v.group&&k[2]===v.kind&&k[1]!==_PLIB_OLD&&k[1]!=='Sets'),r=L.find(k=>k[4]&&Object.entries(k[4]).every(([f,x])=>[].concat(v[f]).some(y=>x.includes(y))))||L.find(k=>!k[4]);
  const first=(/^[A-Z]+/.exec(v.family||'')||[''])[0];   // family starts with the code of the first colour: another colour keeps its letters, when this category has them
  return!r?'':L.some(k=>k[0].split(' ').includes(first))?first:r[0].split(' ')[0];
}

/* ── New product. It is a draft on this device, 'new', until it is created. The page is _plibProduct in js/product-library-edit.js ── */
const _plibNewIt=()=>({id:'new',code:'',name:'',a:null,s:null,group:'',kind:'',seasons:[],old:'',tpl:null,trims:null,real:[],v:{},stock:null,sizes:[],made:[],pos:[],mine:[],po:{},colour:'',tags:{},ok:{},miss:[],text:''});
const _plibNewName=v=>{const n=v.name.trim(),c=(v.colour||'').trim();return v.family&&c&&!n.includes('|')?n+' | '+c:n;};   // a new colour is named "Name | Colour", like the others
// What a new product must have before it can be created: its category gives the code, its sizes the barcodes. The same shape as plibGaps
const _plibNewMust=v=>[!v.name.trim()&&['name','Name','Type the name'],!v.kind&&['kind','Category','Choose the category'],!v.sizes.length&&['sizes','Sizes','Tick at least one size'],v.family&&!(v.colour||'').trim()&&['colour','Colour','Type the colour']].filter(Boolean).map(([k,label,ask])=>({k,label,imp:true,grp:k==='sizes'?k:'name',f:k,ask}));
const _plibNewNeed=v=>{const l=_plibNewMust(v).map(x=>x.label.toLowerCase()),miss=v.kind?plibNextCode(_plibLetters(v)).miss:[];return l.length?'fill: '+l.join(', '):miss.length?'wait until '+miss.join(' and ')+' have loaded. If they do not, press Refresh':'';};
function _plibNewCode(v){
  const p=_plibLetters(v);if(!p)return'';_plibCount(p);
  const c=_plibCnt[p];return c.ok?`The code will be ${plibNextCode(p).code}.`:c.run?'Looking up the next code.':'The next code could not be looked up.';
}
function _plibNewFam(M,v){   // a new colour of a product that is here
  const G=v.family&&(M.fam[v.family]||[M.by.get(v.family.split('.')[0])]).filter(Boolean);
  return G&&G.length?`<div class="plib-note">A new colour of ${_plibEsc(_plibBase(G[0].name))}. Everything was copied from it. Type the colour and add its pictures. <button data-k="nofam">Make it a product of its own</button></div>`:'';
}
async function plibCreate(approve,skip){   // skip and left: as in plibSave. What was left out moves to the new product, still typed
  const v=_plibView(_plibNewIt()),need=_plibNewNeed(v),pre=_plibLetters(v),d=_plibDrafts().new||{},want={},M=_plibModel(),left=Object.assign({},skip,_plibWrong(_plibNewIt(),d));
  if(need)return{err:'To create it, '+need+'.'};
  if(!pre)return{err:'This category cannot be made here.'};
  Object.keys(d).filter(f=>!left[f]).forEach(f=>{want[f]=[null,_plibClean(f,d[f].v)];});
  const sent=Object.assign({},want);want.name=[null,_plibNewName(v).slice(0,160)];
  const jobs=[{make:pre,name:want.name[1],want,approve}],src=v.family&&!M.fam[v.family]&&v.family.split('.')[0];
  if(src)jobs.push({code:src,name:(M.by.get(src)||{}).name||src,want:{family:[null,v.family]}});   // the first new colour also puts the old one in the group
  const r=await _plibWrite(jobs);
  if(r.ok){_plibDone('new',sent,r.codes[0]);_plibNewGone();if(Object.keys(left).length)r.left=left;}delete _plibCnt[pre];
  return r;
}
async function _plibCreateNow(approve){
  const v=_plibView(_plibNewIt()),must=_plibNewMust(v),skip={};if(must.length)return _plibSpot(must[0].f);
  const same=_plibModel().items.find(i=>i.name.trim().toLowerCase()===_plibNewName(v).toLowerCase()&&(i.colour||'').toLowerCase()===(v.colour||'').trim().toLowerCase());
  if(same&&!await poAsk(`There is already a product called "${same.name}"${same.code?' ('+same.code+')':''}. Create another one?`,{ok:'Create another',no:'Go back'}))return;
  if(!await _plibChartAsk(_plibDrafts().new||{}))skip.sizeChart=_PLIB_OUT;
  const r=await plibCreate(approve,skip),here=currentPage==='library'&&_plib.r.tab==='new';   // the person may have gone to another page while it was saving: then stay there
  const rest=r.left&&Object.keys(r.left);_plib.msg=r.ok?rest?{code:r.codes[0],ok:true,left:r.left}:null:{code:'new',err:r.err||'Someone changed the other colour meanwhile. Nothing was saved. Try again.'};
  if(r.ok){showToast(r.codes[0]+' was created'+(approve?' and approved.':'.')+(rest?` Not saved yet: ${rest.map(f=>_PLIB_F[f].toLowerCase()).join(', ')}.`:''));if(here&&rest)window.addEventListener('hashchange',()=>_plibSpot(rest[0]),{once:true});if(here)location.hash=_plibHref('p',r.codes[0],...rest?[_plibFieldGrp(rest[0])]:[]);}else if(!here)showToast('The new product was not created. '+_plib.msg.err,true);
  _plibPaint();
}
// A product that is on Shopify without a code: a record with its code, linked by shopifyProductId. Shopify itself is not changed.
async function plibGiveCode(id){
  const it=_plibModel().by.get(id),held=it&&_plibHeldFor(it.name),pre=held?/^[A-Z]+/.exec(held)[0]:it&&_plibLetters({group:it.group,kind:it.kind}),miss=pre?plibNextCode(pre).miss:[];
  if(!_PLIB_TU_OK)return{err:'Waiting for the answer from TU.'};
  if(!it||it.code)return{err:'This product has a code.'};
  if(!pre)return{err:'Its category is not known, so its code letters are not known.'};
  if(miss.length)return{err:'Not possible until '+miss.join(' and ')+' have loaded. Press Refresh.'};
  return _plibWrite([{key:id,make:pre,code:held,name:it.name,extra:{shopifyProductId:id.slice(8)}}]);
}
const _plibGiveHtml=it=>`<p><button data-k="give" data-v="${_plibEsc(it.id)}"${_PLIB_TU_OK?'':' disabled'}>Give it a code</button> ${_PLIB_TU_OK?`It will be ${_plibEsc(_plibHeldFor(it.name)||'the next free one')}. Shopify is not changed: the code must still be typed there.`:'Waiting for the answer from TU.'}</p>`;

/* ── colours: one colour = one code = one PO. articles.family is the same text on every colour of a product ── */
const _plibFam=it=>it.family&&_plibModel().fam[it.family]||[it];
const _plibCodeOnly=c=>c&&/-[TB]$/.test(c)?c.slice(-2):'';
function _plibMaybe(M,it){   // may be another colour: the same Shopify product, or the same name before "|"
  const ids=i=>Object.values(i.v).flat().map(x=>x.product_id).filter(Boolean),mine=new Set(ids(it)),base=i=>i.name.includes('|')?_plibBase(i.name).toLowerCase():'',b=base(it);
  return M.items.filter(i=>i.code&&i!==it&&!(it.family&&i.family===it.family)&&(ids(i).some(x=>mine.has(x))||b&&!_PLIB_COLOURS.test(b)&&base(i)===b&&i.group===it.group&&_plibCodeOnly(i.code)===_plibCodeOnly(it.code)));
}
function _plibColours(M,it,off){
  const G=_plibFam(it).slice().sort((a,b)=>a.ret-b.ret||(a.code<b.code?-1:1)),bar=_plib.vm==='bars',Z=[...new Set(G.flatMap(i=>i.sizes))].sort((a,b)=>_plibOrder(a)-_plibOrder(b)),may=_plibMaybe(M,it),sum=L=>L.some(x=>x!=null)?L.reduce((n,x)=>n+(x||0),0):null;
  const cell=(i,z)=>{const on=i.made.includes(z),n=i.stock?i.stock[z]||0:null;if(!i.sizes.includes(z))return'<td class="n plib-mute">-</td>';const b=bar&&_plibBar1(i,z,M.bars);return`<td class="${bar?'plib-mono':'n'}${on?'':' off'}">${bar?b.code?_plibEsc(b.code)+(b.ok?'':'<small class="plib-from">Used twice</small>'):'<small class="plib-from">'+b.text+'</small>':_plibNum(n)}${on?'':'<small>Not made now</small>'}</td>`;};
  return`${G.length>1?`<div class="plib-acts"><span class="plib-seg" role="group" aria-label="Show in the grid">${[['','Pieces'],['bars','Barcodes']].map(([k,l])=>`<button data-k="vm" data-v="${k}" aria-pressed="${(_plib.vm||'')===k}">${l}</button>`).join('')}</span><span class="plib-mute">${_plibWords(G.length,'colour')}, ${_plibWords(Z.length,'size')}</span></div>
    <div class="plib-tw"><table class="plib-t plib-cg"><thead><tr><th>Colour</th>${Z.map(z=>`<th class="${bar?'':'n'}">${_plibEsc(z)}</th>`).join('')}${bar?'':'<th class="n">Total</th>'}<td></td></tr></thead><tbody>${G.map(i=>`<tr${i===it?' class="on" aria-current="true"':''}><th scope="row"><a class="plib-who" href="${_plibHref('p',i.id)}">${_plibPic(i,120)}<span><b>${_plibDot(i)} ${_plibEsc(_plibColour(i))}</b><small>${_plibEsc(i.code)}, ${i.ret?'retired':i.need?i.need+' important missing':i.wait?'not approved yet':i.miss.length?i.miss.length+' not filled':'complete'}</small></span></a></th>${Z.map(z=>cell(i,z)).join('')}${bar?'':`<td class="n"><b>${_plibNum(i.pieces)}</b></td>`}<td class="n">${off?'':`<button data-k="leave" data-v="${_plibEsc(i.code)}" aria-label="Take ${_plibEsc(_plibColour(i))} out of this product">Take out</button>`}</td></tr>`).join('')}</tbody>
      ${bar?'':`<tfoot><tr class="sum"><th scope="row">All colours</th>${Z.map(z=>`<td class="n">${_plibNum(sum(G.map(i=>i.stock?i.stock[z]||0:null)))}</td>`).join('')}<td class="n">${_plibNum(sum(G.map(i=>i.pieces)))}</td><td></td></tr></tfoot>`}</table></div>`:'<p class="plib-mute">This is the only colour. One colour has one code and one PO.</p>'}
    ${off?'':`${may.length?`<p class="plib-say"><b>Are these other colours of it?</b> Tick them and press Join.</p><div class="plib-cks">${may.slice(0,12).map(i=>`<label class="plib-ck"><input type="checkbox" id="plib-j-${_plibEsc(i.code)}" data-n="join" data-i="${_plibEsc(i.code)}"${_plib.jn.has(i.code)?' checked':''}><span>${_plibEsc(i.name)} <small class="plib-mute">${_plibEsc(i.code)}</small></span></label>`).join('')}</div>`:''}
    <div class="plib-acts plib-ja"><button data-k="colour">Add a colour</button><input id="plib-jc" data-n="code" aria-label="Code of another colour" placeholder="Or the code of another colour" autocomplete="off" value="${_plibEsc(_plib.jc||'')}"><button data-k="join">Join</button></div>`}`;
}
async function _plibAddColour(v,it){
  const all=_plibDrafts(),w=_plibView(it);
  if(all.new&&!await poAsk('A new product is already started and not created. Throw it away?',{ok:'Throw it away',no:'Keep it'}))return;
  const d={};['name','group','kind','style','seasons','fabricTypes','work','leadDays','sizeChart','sizes','trims',...Object.keys(_PLIB_F).filter(f=>f.startsWith('tags.')&&f!=='tags.color')].forEach(f=>{const x=f==='name'?_plibBase(w.name):w[f];if(_plibStr(x)!=='null')d[f]={b:null,v:JSON.parse(JSON.stringify(x))};});
  d.sizes={b:null,v:_plibClean('sizes',w.sizes)};d.family={b:null,v:it.family||it.code+'.'+Date.now().toString(36)};   // the text starts with the code of the first colour
  all.new=d;_plibNewGone();_plibDrKeep();_plib.msg=null;location.hash=_plibHref('new');
}
async function _plibJoin(v,it){
  const M=_plibModel(),typed=String(_plib.jc||'').trim().toUpperCase(),codes=[..._plib.jn,...typed?[typed]:[]].filter(c=>c!==it.code),bad=codes.find(c=>!M.by.get(c)||!M.by.get(c).code);
  if(bad||!codes.length)return showToast(bad?'There is no product with the code '+bad+'.':'Tick a product or type its code first.',true);
  const L=[...new Set(codes.flatMap(c=>_plibFam(M.by.get(c))))].filter(i=>!it.family||i.family!==it.family);   // a colour that has its own group brings the group
  if(!L.length||!await poAsk(`Make ${[it,...L].map(i=>i.name+' ('+i.code+')').join(', ')} the colours of one product?`,{ok:'Join',no:'Go back'}))return;
  const id=it.family||it.code+'.'+Date.now().toString(36),r=await _plibWrite([...it.family?[]:[it],...L].map(i=>({code:i.code,name:i.name,want:{family:[_plibRaw(i.a,'family'),id]}})));
  if(r.ok){_plib.jn.clear();_plib.jc='';_plibFresh();}
  showToast(r.ok?'Joined. They are now colours of one product.':r.err||'Someone changed one of them meanwhile. Nothing was saved.',!r.ok);
}
async function _plibLeave(code){
  const i=_plibModel().by.get(code);if(!await poAsk(`Take ${i.name} (${code}) out of this product? Only the link between the colours is removed.`,{ok:'Take out',no:'Go back'}))return;
  const r=await _plibWrite([{code,name:i.name,want:{family:[i.family,null]}}]);showToast(r.ok?'Taken out.':r.err||'Someone changed it meanwhile. Nothing was saved.',!r.ok);
}

/* ── change several products: chosen on the Products tab, each product its own transaction, 10 at a time ── */
const _PLIB_BULK=[['seasons','Set the seasons'],['add','Add a tag'],['less','Remove a tag'],['retire','Retire'],['use','Set to In use']],_PLIB_BULK_MAX=100;
function _plibBulkBar(){
  const B=_plib.bk,n=B.ids.size,on=n?new Set(_plibFind(_plibModel()).L.map(i=>i.id)):null,off=n?[...B.ids].filter(i=>!on.has(i)).length:0,tags=Object.keys(_PLIB_TAGS).filter(k=>_PLIB_TAGS[k][1]),sel=(k,label,o)=>`<select id="plib-k-${k}" data-n="bk" data-i="${k}" aria-label="${label}">${o.map(([v,t])=>`<option value="${_plibEsc(v)}"${B[k]===v?' selected':''}>${_plibEsc(t)}</option>`).join('')}</select>`;
  const ready=/^(retire|use)$/.test(B.do)||(B.do==='seasons'?B.sea.length:B.val);
  return`${B.bad&&B.bad.length?`<div class="plib-note bad" role="alert"><b>${_plibWords(B.bad.length,'product')} not changed, still ticked:</b> ${B.bad.map(_plibEsc).join(' ')}</div>`:''}<div class="plib-bulk"><b>${_plibWords(n,'product')} chosen</b>${off?`<span class="plib-from">${off} not on this list now</span>`:''}<button data-k="bkall">Tick the first ${_PLIB_BULK_MAX}</button>${n?'<button data-k="bknone">Clear the ticks</button>':''}
    ${sel('do','What to change',_PLIB_BULK)}${B.do==='seasons'?_plibSeasons().map(s=>`<label class="plib-ck"><input type="checkbox" id="plib-k-${_plibEsc(s.id)}" data-n="bk" data-i="sea" data-z="${_plibEsc(s.id)}"${B.sea.includes(s.id)?' checked':''}><span>${_plibEsc(s.name)}</span></label>`).join(''):/^(retire|use)$/.test(B.do)?'':sel('tag','Tag',tags.map(k=>[k,_PLIB_TAGS[k][0]]))+sel('val','Choice',[['','Choose'],..._plibList(B.tag).filter(o=>!o.off||B.do==='less').map(o=>[o.id,o.name])])}
    <button class="key" data-k="bkgo"${!n||!ready||n>_PLIB_BULK_MAX||B.run?' disabled':''}>${B.run?'Saving':'Change '+_plibWords(n,'product')}</button><button data-k="bulk">Close</button>${n>_PLIB_BULK_MAX?`<span class="plib-from">At most ${_PLIB_BULK_MAX} together.</span>`:''}</div>`;
}
function _plibBulkWant(B){   // {field:[,function of the saved value]}
  if(B.do==='seasons'){const l=_plibSeasons().map(s=>s.id).filter(s=>B.sea.includes(s));return{seasons:[,()=>l]};}
  if(B.do==='retire'||B.do==='use')return{active:[,()=>B.do==='use']};
  const k=B.tag,x=B.val,max=_PLIB_TAGS[k][1];
  return{['tags.'+k]:[,now=>{
    if(max<2)return B.do==='add'?x:now===x?null:now;
    const l=(now||[]).filter(y=>y!==x&&(B.do==='less'||_plibBeside(k,x,y)));if(B.do==='less')return l.length?l:null;
    if(l.length>=max)throw _plibStop(`it already has ${max} for "${_PLIB_TAGS[k][0]}".`);
    return(now||[]).includes(x)?now:_plibLed(k,[...l,x]);
  }]};
}
async function plibBulk(ids,want){   // gives the products that were not changed, by name
  const bad=[];
  for(let i=0;i<ids.length;i+=10)await Promise.all(ids.slice(i,i+10).map(async id=>{
    const it=_plibModel().by.get(id),two=it&&it.two&&!(it.a&&(it.a.log||[]).length);
    const r=!it?{err:'it is not in the list.'}:!it.code?{err:'it has no code yet.'}:two?{err:'two names use this code. Open it first.'}:await _plibWrite([{code:id,name:it.name,want}],true);
    if(!r.ok)bad.push({id,say:`${it?it.name:id} (${id}): ${r.err||'someone changed it meanwhile.'}`});
  }));
  _plibKeep();return bad;
}
async function _plibBulkGo(){
  const B=_plib.bk,ids=[...B.ids].slice(0,_PLIB_BULK_MAX);if(B.run||!ids.length)return;
  const M=_plibModel(),on=new Set(_plibFind(M).L.map(i=>i.id)),off=ids.filter(i=>!on.has(i)),its=l=>l.map(i=>M.by.get(i)).filter(Boolean);   // off: ticked, but a new search or filter hides them
  if(!await poAsk([`${_PLIB_BULK.find(x=>x[0]===B.do)[1]} on ${_plibWords(ids.length,'product')}?`,B.do==='seasons'?'It replaces the seasons they have now.':'',off.length?`${off.length} of them ${off.length===1?'is':'are'} not on the list you see now: ${_plibNames(its(off).map(i=>i.name+' ('+(i.code||'no code')+')'))}.`:'',B.do==='retire'?_plibRetireNote(its(ids)):''].filter(Boolean).join(' '),{ok:'Change them',no:'Go back'}))return;
  B.run=true;_plibPaint();
  const bad=await plibBulk(ids,_plibBulkWant(B));
  Object.assign(B,{run:false,bad:bad.map(x=>x.say),ids:new Set(bad.map(x=>x.id))});
  if(ids.length>bad.length)showToast(_plibWords(ids.length-bad.length,'product')+' changed.');
}

/* ── the list you see, as a file ── */
async function _plibExport(kind){
  const M=_plibModel(),rows=_plibFind(M).L.map(i=>[i.code||'No code',i.name,i.group+', '+i.kind,i.colour||'',i.ret?'Retired':'In use']).sort((a,b)=>a[0]<b[0]?-1:1),name='Products-'+_plibDay(Date.now());
  if(kind==='pdf'){if(await window.printDocument({type:'generic',filename:name+'.pdf',data:{documentNumber:name,title:'Products',subtitle:_plibWords(rows.length,'product'),bodyHtml:rows.map(r=>r.filter(Boolean).join('   ')).join('\n'),urduLevel:'none'}})===false)return false;}   // no PDF was made: the print engine has said why
  else{
    if(typeof XLSX==='undefined'&&!await gvLib('xlsx').catch(()=>null)){showToast('The spreadsheet library did not load. Refresh and try again.',true);return false;}
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Code','Name','Category','Colour','Status'],...rows]),'Products');XLSX.writeFile(wb,name+'.xlsx');
  }
  showToast(_plibWords(rows.length,'product')+' in the file: the list you see now. For all of them choose "Everything" first.');
  return true;
}

/* ── Read Shopify now: the daily copy, on request (netlify/functions/shopify-catalog-now-background.js). That function gives no answer,
   so its own record, shopify_sync_meta/catalog_sync, is read until it shows a new run ── */
let _plibShopMs=5000,_plibShopRun=false;
async function plibShopNow(){
  if(_plibShopRun||!plibCanEdit())return;
  const rec=()=>_plibDoc('shopify_sync_meta','catalog_sync'),at=m=>m&&m.last_run_at&&m.last_run_at.toMillis?m.last_run_at.toMillis():0,end=Date.now()+240000;
  _plibShopRun=true;_plibPaint();
  try{
    const was=at(await rec()),r=await fetch('/.netlify/functions/shopify-catalog-now-background',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:await auth.currentUser.getIdToken()})});
    if(!r.ok)throw new Error('the server answered '+r.status);
    let m;do{
      if(Date.now()>end)throw new Error('there was no result after 4 minutes');
      await new Promise(ok=>setTimeout(ok,_plibShopMs));m=await rec().catch(()=>null);
    }while(!(at(m)>was&&/^(success|error)$/.test(m.last_status)));
    if(m.last_status==='error')throw new Error(m.last_error||'the server says it failed');
    await _plibRead('shop');_plibKeep();
    showToast('Shopify was read. '+_plibWords(m.articles_written||0,'code')+' found.');
  }catch(e){console.warn('[library] Shopify:',e);showToast('Shopify could not be read: '+(e&&e.message||e),true);}
  _plibShopRun=false;_plibPaint();
}

/* ── tags ── */
function _plibTagBox(it,v,dis,tick,field){   // choices, never free text. The ones that count for "Missing details" come first
  const sure=it.tags.sure||{},styles=_plibList(v.group+' > '+v.kind).filter(o=>!o.off||o.id===v.style);if(v.style&&!styles.some(o=>o.id===v.style))styles.push({id:v.style,name:v.style});
  return`<div class="plib-form">${field('style','Style',`<select id="plib-e-style" data-e="style"${styles.length?dis:' disabled'}><option value="">${v.kind?'Choose':'Choose the category first'}</option>${styles.map(o=>`<option value="${_plibEsc(o.id)}"${o.id===v.style?' selected':''}>${_plibEsc(o.name)}</option>`).join('')}</select>`,'','label')}${Object.entries(_PLIB_TAGS).map(([k,[label,max]])=>{
    const f='tags.'+k,x=v[f],has=[].concat(x||[]),o=_plibList(k).filter(y=>!y.off||has.includes(y.id)),note=sure[k]==='guess'?'<small class="plib-from">A guess. Please check it.</small>':'';
    if(!max)return field(f,label+', gsm',`<input id="plib-e-${f}" data-e="${f}" type="number" inputmode="numeric" min="50" max="1500" value="${_plibEsc(x||'')}"${dis}>${note}`,'','label');
    if(max===1)return field(f,label,`<select id="plib-e-${f}" data-e="${f}"${dis}><option value="">${_PLIB_TAGS[k][3]||'Choose'}</option>${o.map(y=>`<option value="${_plibEsc(y.id)}"${x===y.id?' selected':''}>${_plibEsc(y.name)}</option>`).join('')}</select>${note}`,'','label');
    return field(f,label,`<div class="plib-cks sm">${has.map(y=>tick(f,y,'on',_plibName(k,y),true)).join('')}${has.length<max?`<select id="plib-e-${f}" data-e="${f}" data-i="+" aria-label="Add: ${label}"${dis}><option value="">${has.length?'Add another':_PLIB_TAGS[k][3]||(k==='color'?'Main one first':'Up to '+max)}</option>${o.filter(y=>!has.includes(y.id)).map(y=>`<option value="${_plibEsc(y.id)}">${_plibEsc(y.name)}</option>`).join('')}</select>`:''}</div>${note}`);
  }).join('')}</div>${it.tags.why?`<p class="plib-mute">Note: ${_plibEsc(it.tags.why)}${it.tags.missing?' '+_plibEsc(it.tags.missing):''}</p>`:''}`;
}
const _plibTagLists=()=>[...Object.keys(_PLIB_TAGS).filter(k=>_PLIB_TAGS[k][1]).map(k=>[k,_PLIB_TAGS[k][0]]),...Object.entries(_PLIB_TREE).flatMap(([c,s])=>Object.keys(s).map(x=>[c+' > '+x,x]))];
function _plibTagsTab(M,k){
  if(k==='load'&&_plibOwner())return _plibLdTab();
  const lists=_plibTagLists(),c=lists.find(l=>l[0]===k)||lists[0],key=c[0],own=_plibOwner(),sub=key.split(' > '),dis=own?'':' disabled';
  if(!_plib.tf||_plib.tf.k!==key)_plib.tf={k:key,rows:_plibList(key),add:'',err:''};
  const T=_plib.tf,count=id=>M.items.filter(i=>sub[1]?i.group===sub[0]&&i.kind===sub[1]&&i.style===id:i.f[key].includes(id)).length,link=id=>_plibTo('every',sub[1]?{cat:[sub[0]],sub:[sub[1]],style:[id]}:{[key]:[id]});
  const nav=(title,l)=>`<h2>${title}</h2>${l.map(([x,n])=>`<a href="${_plibHref('tags',x)}"${x===key?' aria-current="true"':''}>${_plibEsc(n)}</a>`).join('')}`;
  return`<div class="plib-tg"><nav class="plib-box" aria-label="Lists">${own?`<a href="${_plibHref('tags','load')}">Load tags from a file</a>`:''}${nav('Tags',lists.filter(l=>!l[0].includes(' > ')))}${Object.keys(_PLIB_TREE).map(g=>nav('Styles: '+_plibEsc(g),lists.filter(l=>l[0].startsWith(g+' > ')))).join('')}</nav>
    <section class="plib-box"><h2>${sub[1]?'Styles of ':''}${_plibEsc(c[1])}</h2><p class="plib-mute">${own?'A new name shows everywhere at once. A hidden choice cannot be picked any more; products that have it keep it.':'Afnan and Ammar can change this list.'}</p>
    <ul class="plib-ul">${T.rows.map((r,i)=>`<li class="${r.off?'off':''}"><input id="plib-tg-${i}" data-n="tag" data-i="${i}" aria-label="Name of ${_plibEsc(r.id)}" value="${_plibEsc(r.name)}" maxlength="40"${dis}><a href="${link(r.id)}">${_plibWords(count(r.id),'product')}</a>${own?`<button data-k="tagoff" data-v="${i}" aria-pressed="${r.off}">${r.off?'Show again':'Hide'}</button>`:''}</li>`).join('')}</ul>
    ${own?`<div class="plib-acts"><input id="plib-tg-new" data-n="tagadd" aria-label="New choice" placeholder="New choice" value="${_plibEsc(T.add)}" maxlength="40" autocomplete="off"><button data-k="tagadd">Add</button></div>${T.err?`<p class="plib-note bad" role="alert">${_plibEsc(T.err)}</p>`:''}<div class="plib-acts"><button class="key" data-k="tagsave"${_plibBusy.has('product_tags')?' disabled':''}>Save the list</button><button data-k="tagundo">Undo</button></div>`:''}</section></div>`;
}
const _plibTagBad=rows=>{const n=rows.map(r=>r.name.trim().toLowerCase());return n.some(x=>!x)?'Each choice needs a name.':rows.some(r=>/[|>]/.test(r.name))?'A name cannot have | or > in it.':new Set(n).size<n.length?'Two choices have the same name.':'';};
function _plibTagAdd(){
  const T=_plib.tf,name=T.add.trim(),old=T.rows.find(r=>r.id.toLowerCase()===name.toLowerCase());
  T.err=old?'"'+old.id+'" is already in this list'+(old.name!==old.id?', shown as "'+old.name+'"':'')+'.':_plibTagBad([...T.rows,{id:name,name}]);
  if(!T.err){T.rows.push({id:name,name,off:false});T.add='';}
}
async function _plibTagSave(){   // only what differs from the list in the code is saved
  const T=_plib.tf;if(T.add.trim()){_plibTagAdd();if(T.err)return;}
  T.err=_plibTagBad(T.rows);if(T.err)return;
  const sub=T.k.split(' > '),std=(sub[1]?_PLIB_TREE[sub[0]][sub[1]]:_PLIB_TAGS[T.k][2]).split('|'),x={add:T.rows.map(r=>r.id).filter(id=>!std.includes(id)),names:Object.fromEntries(T.rows.filter(r=>r.name.trim()!==r.id).map(r=>[r.id,r.name.trim()])),hide:T.rows.filter(r=>r.off).map(r=>r.id)};
  const err=await _plibSetting('product_tags','tg',{lists:Object.assign({},_plibD.tg&&_plibD.tg.lists,{[T.k]:x})});
  if(err)T.err=err;else{_plib.tf=null;showToast('Saved.');}
}

/* ── inputs (data-n) and buttons (data-k) of this file; js/product-library-edit.js calls these and paints afterwards ── */
function _plibNewOn(t,d){
  const B=_plib.bk;
  if(d.n==='join'){if(t.checked)_plib.jn.add(d.i);else _plib.jn.delete(d.i);return;}
  if(d.n==='code'){_plib.jc=t.value;return;}
  if(d.n==='fq'){_plib.fq=t.value;_plibPaint();return;}
  if(d.n==='tag'){_plib.tf.rows[d.i].name=t.value;return;}
  if(d.n==='tagadd'){_plib.tf.add=t.value;return;}
  if(d.n==='ldt'){_plib.ld.use[t.checked?'add':'delete'](d.i);_plibPaint();return;}
  if(d.n==='pick'){if(t.checked)B.ids.add(d.b);else B.ids.delete(d.b);}
  else if(d.i==='sea')B.sea=t.checked?[...B.sea,d.z]:B.sea.filter(x=>x!==d.z);
  else{B[d.i]=t.value;if(d.i!=='val')B.val='';}
  _plibPaint();
}
const _PLIB_DO={
  colour:_plibAddColour,join:_plibJoin,leave:_plibLeave,bkgo:_plibBulkGo,tagsave:_plibTagSave,tagadd:_plibTagAdd,
  async give(v){const r=await plibGiveCode(v);if(r.ok)location.hash=_plibHref('p',r.codes[0]);showToast(r.ok?`${r.codes[0]} is given. Now type it in Shopify as the SKU, for example ${r.codes[0]}-M. Shopify was not changed.`:r.err,!r.ok);},
  shopnow:plibShopNow,
  xls(){_plibExport('xls');},
  pdf(){_plibExport('pdf');},
  nofam(v,it){_plibSet(it,'family',null);},
  vm(v){_plib.vm=v;},
  bulk(){_plib.bk=_plib.bk?null:{ids:new Set(),do:'seasons',sea:[],tag:'color',val:''};},
  bkall(){_plibFind(_plibModel()).L.filter(i=>i.code).slice(0,_PLIB_BULK_MAX).forEach(i=>_plib.bk.ids.add(i.id));},
  bknone(){_plib.bk.ids.clear();},
  tagoff(v){const r=_plib.tf.rows[v];r.off=!r.off;},
  tagundo(){_plib.tf=null;}
};

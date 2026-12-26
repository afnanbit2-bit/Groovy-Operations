/* product-library-trims.js: the Product Library, trims (loads after the other product-library files; saving and what a PO needs are in js/trims.js).
   The Trims box on a product, the Trims tab, and the small product page for Raees, who sees and changes trims only.
   A draft keeps a size as what differs from the line ({itemCode,itemName,pricePerUnit} and/or {qtyPerPiece}); _plibTrimClean makes the saved shape. */

/* ── the Store's items, for choosing one and for how many there are. The Store's own copy when it is loaded, else one read an hour ── */
let _plibItRun=null;
const _plibItems=()=>typeof allItems!=='undefined'&&allItems.length?allItems:_plibD&&_plibD.items&&_plibD.items.list||[];
const _plibItem=code=>_plibItems().find(i=>i.code===code);
const _plibItLabel=i=>i.itemCode?i.itemCode+(i.itemName&&i.itemName!==i.itemCode?' '+i.itemName:''):i.itemName||'';
const _plibItStock=code=>{const i=_plibItem(code);return i?_plibNum(i.sizeSpecific?Object.values(i.sizes||{}).reduce((n,x)=>n+(parseInt(x)||0),0):Number(i.balance)||0)+' '+(i.unit||'pcs')+' in the Store':'';};
async function _plibStoreWait(){for(let i=0;i<20&&typeof _storeLoadAttempted!=='undefined'&&_storeLoadAttempted&&!allItems.length&&!_storeLoadErrors.store_items;i++)await new Promise(r=>setTimeout(r,250));}   // the Store is reading them right now
function _plibNeedItems(force){
  if(_plibItRun||!_plibD||typeof allItems!=='undefined'&&allItems.length||!force&&_plibD.items&&Date.now()-_plibD.items.at<3600000)return;
  _plibItRun=(async()=>{
    await _plibStoreWait();if(typeof allItems!=='undefined'&&allItems.length)return;
    const rows=await _plibDocs(collection(db,'store_items'));
    _plibD.items={at:Date.now(),list:rows.map(r=>({code:r.code||r.id,name:r.name||'',unit:r.unit||'',sizeSpecific:!!r.sizeSpecific,sizes:r.sizes||null,balance:r.balance||0}))};_plib.itErr=false;_plibKeep();
  })().catch(e=>{console.warn('[library] store items:',e);_plib.itErr=true;}).finally(()=>{_plibItRun=null;_plibPaint();});
}
function _plibTrimLook(){   // called when a page opens: the pages about trims need the items, and #library/p/CODE/trims starts at the trims
  const {tab,a}=_plib.r,box=tab==='p'&&a[1]==='trims';
  if(tab!=='trims'&&!box&&plibCanEdit())return;
  _plibLoad().then(()=>{_plibNeedItems();if(box&&plibCanEdit()){const el=document.querySelector('#plib [data-p="trims"]');if(el)el.scrollIntoView({block:'center'});}});
}
// The last price typed for a store item, on any product.
function _plibTrimPrice(code){
  let up=-1,p=0;
  Object.values(_plibD.trims||{}).forEach(t=>t.items.forEach(l=>[l,...Object.values(l.bySize||{})].forEach(x=>{if(x.itemCode===code&&x.pricePerUnit>0&&t.up>up){up=t.up;p=x.pricePerUnit;}})));
  return p;
}

/* ── the draft ── */
const _plibTrimStop=it=>!it.code&&it.id!=='new'?'This product needs a code first.':!_plibD.trims&&it.id!=='new'?'The trims have not loaded, so they cannot be changed now.':'';
function _plibTrimList(it){   // what is on screen now, as a copy that can be changed. A size holds only what differs
  return(_plibView(it).trims||[]).map(t=>{
    const o=Object.assign({},t);if(!t.bySize)return o;
    o.bySize={};Object.keys(t.bySize).forEach(z=>{const x=trimFor(t,z),e=o.bySize[z]={},s=t.bySize[z];
      if('itemCode' in s&&s.itemCode!==t.itemCode)Object.assign(e,{itemCode:s.itemCode,itemName:s.itemName,pricePerUnit:s.pricePerUnit});
      if(s.qtyPerPiece!==undefined&&(s.qtyPerPiece===null||x.qtyPerPiece!==trimEach(t)))e.qtyPerPiece=s.qtyPerPiece;
      if(!Object.keys(e).length)delete o.bySize[z];});
    return o;
  });
}
function _plibTrimClean(v){
  return v&&v.map(t=>{
    const o=Object.assign({},t),b={};delete o.bySize;
    Object.keys(t.bySize||{}).forEach(z=>{const x=trimFor(t,z);if(x.itemCode!==t.itemCode||x.qtyPerPiece!==trimEach(t))b[z]=Object.assign({},t.bySize[z],x);});
    if(Object.keys(b).length)o.bySize=b;
    return o;
  });
}
// What is still wrong with the list, or ''. The Store's form asks for a price too, for the cost of one piece.
function _plibTrimBad(v){
  const seen=new Set(),pick=x=>x.itemName?`"${x.itemName}" is not an item of the Store. Choose one from the list.`:'Choose a store item on each line, or remove the line.',num=n=>n>0&&n<=100000;
  for(const t of v||[]){
    const n=t.itemName||t.itemCode;
    if(!t.itemCode)return pick(t);
    if(seen.has(t.itemCode))return n+' is on two lines. Put it on one.';
    seen.add(t.itemCode);
    if('qtyPerPiece' in t&&!num(t.qtyPerPiece))return`How many ${n} go on one piece?`;
    if(!num(t.pricePerUnit))return`Type the price of one ${n}.`;
    if(t.bySize&&!Object.keys(t.bySize).length)return`${n}: fill what is different for a size, or choose "Same for all sizes".`;
    for(const [z,s] of Object.entries(t.bySize||{})){
      const own='itemCode' in s&&s.itemCode!==t.itemCode;
      if(own&&!s.itemCode)return`${n}, size ${z}: ${pick(s)}`;
      if(s.qtyPerPiece!==undefined&&s.qtyPerPiece!==0&&!num(s.qtyPerPiece))return`${n}, size ${z}: how many go on one piece?`;
      if(own&&s.qtyPerPiece!==0&&!num(s.pricePerUnit))return`${n}, size ${z}: type the price of one ${s.itemName}.`;
    }
  }
  return'';
}
function _plibTrimEdit(t,it){   // one box of the Trims box: data-i line, data-z size, data-w what
  if(_plibTrimStop(it))return;
  const {i,z,w}=t.dataset,L=_plibTrimList(it),l=L[i],x=t.value.trim();if(!l)return;
  const o=z?(l.bySize[z]=l.bySize[z]||{}):l;let picked=false;
  if(w==='item'){
    const q=x.toLowerCase(),all=_plibItems(),same=all.filter(k=>k.name.toLowerCase()===q),hit=all.find(k=>_plibItLabel({itemCode:k.code,itemName:k.name}).toLowerCase()===q)||all.find(k=>k.code.toLowerCase()===q)||(same.length===1?same[0]:null);
    if(!x&&z)['itemCode','itemName','pricePerUnit'].forEach(k=>delete o[k]);
    else if(!hit||hit.code!==o.itemCode)Object.assign(o,{itemCode:hit?hit.code:'',itemName:hit?hit.name:x,pricePerUnit:hit?_plibTrimPrice(hit.code)||null:null});
    picked=!!hit&&q===_plibItLabel({itemCode:hit.code,itemName:hit.name}).toLowerCase();
  }else{
    const n=x===''?null:Math.round(Number(/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(x)?x.replace(/,/g,''):x.replace(',','.'))*1000)/1000,k=w==='qty'?'qtyPerPiece':'pricePerUnit';
    if(z&&x===''&&w==='qty')delete o[k];else o[k]=isNaN(n)?null:n;
  }
  if(z&&!Object.keys(o).length)delete l.bySize[z];
  _plibSet(it,'trims',L);
  const p=t.closest('[data-p]');if(p)p.dataset.d=1;document.getElementById('plib-body')._h='';
  if(!_plib.itErr)_plibNeedItems();if(picked)_plibPaint();else _plibBar();
}
Object.assign(_PLIB_DO,{
  tradd(v,it){const L=_plibTrimList(it);L.push({itemCode:'',itemName:'',qtyPerPiece:1,pricePerUnit:null});_plibSet(it,'trims',L);_plibNeedItems();setTimeout(()=>{const e=document.getElementById(`plib-tr-${L.length-1}-item-`);if(e)e.focus();});},
  trdel(v,it){const L=_plibTrimList(it);L.splice(v,1);_plibSet(it,'trims',L);},
  trsize(v,it){const [i,on]=v.split('|'),L=_plibTrimList(it),l=L[i];if(on&&!l.bySize)l.bySize={};if(!on)delete l.bySize;_plibSet(it,'trims',L);_plibNeedItems();},
  tritems(){_plibNeedItems(true);},
  async trown(v,it){   // the list was saved under another name, but it is right for this product
    if(!await poAsk(`Are these trims right for "${it.name}"? They were saved for "${it.trims.name}".`,{ok:'Yes, they are right',no:'Go back'}))return;
    const r=await _plibWrite([{code:it.code,name:it.name,names:it.real,other:true,want:{trims:[it.trims.items,it.trims.items]}}]);
    showToast(r.ok?'Saved.':r.err||'Someone changed them meanwhile. Look at them again.',!r.ok);
  }
});

/* ── saving: the trim list inside the transaction of _plibWrite. o.tw = the saved list, o.tr = the list after the change ── */
function _plibTrimNext(o){
  const {j,tw}=o,[base,mine]=j.want.trims,now=tw&&tw.items||[],name=o.rec&&o.rec.name||j.name;
  const theirs=!!(tw&&tw.productName&&now.length)&&![name,...j.names||[]].some(n=>n&&_plibSame(n,tw.productName));
  if(theirs&&!j.other)throw _plibStop(`The trims under ${o.code} were saved for "${tw.productName}". Nothing was saved. Open the product and look at its trims first.`);
  if(trimKey(now)===trimKey(mine)&&!theirs)return;
  if(trimKey(now)!==trimKey(base)){o.clash.push({f:'trims',mine,theirs:now,by:((tw.log||[]).slice(-1)[0]||{by:tw.updatedBy}).by});return;}
  o.tr=trimTplNext(tw,mine||[],!tw||theirs?{productCode:o.code,productName:name,productType:name}:{});
  if(theirs){const l=o.tr.log[o.tr.log.length-1];l.from=`for "${tw.productName}": ${l.from}`;}
}
function _plibTrimHeld(id,rec){if(_plibD&&_plibD.trims){_plibTrimPut(_plibD.trims,id,rec);_plibM=null;_plibKeep();}}
const _plibLogs=it=>[...(it.a&&it.a.log||[]),...(it.tpl?it.tpl.log:[])].sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);   // all changes of a product, the oldest first

/* ── the Trims box ── */
function _plibTrimBox(it,v){
  const D=_plibD,isNew=it.id==='new',stop=_plibTrimStop(it),dis=stop?' disabled':'',L=v.trims||[],T=it.tpl||{},made=isNew?v.sizes:it.made,one=made.length===1&&made[0]==='One size';
  if(stop&&!L.length)return`<p class="plib-mute">${stop}</p>`;
  const box=(i,z,w,label,val,ph,more)=>`<input id="plib-tr-${i}-${w}-${_plibEsc(z)}" data-e="trims" data-i="${i}" data-z="${_plibEsc(z)}" data-w="${w}" aria-label="${_plibEsc(label)}" value="${_plibEsc(val==null?'':val)}" placeholder="${_plibEsc(ph==null?'':ph)}" autocomplete="off" maxlength="120"${more||' inputmode="decimal"'}${dis}>`,pick=' list="plib-l-item"';
  const line=(t,i)=>{
    const n=t.itemName||t.itemCode||'trim '+(i+1),zs=t.bySize?[...new Set([...made,...Object.keys(t.bySize)])].sort((a,b)=>_plibOrder(a)-_plibOrder(b)):[],q='qtyPerPiece' in t?t.qtyPerPiece:trimEach(t);
    const gone=t.itemCode&&_plibItems().length&&!_plibItem(t.itemCode);
    return`<li class="plib-tl"><div class="plib-tf"><label class="plib-f"><span>Store item</span>${box(i,'','item','Store item, line '+(i+1),_plibItLabel(t),'Code or name',pick)}</label><label class="plib-f"><span>For one piece</span>${box(i,'','qty',n+' for one piece',q)}</label><label class="plib-f"><span>Price of one, Rs</span>${box(i,'','price','Price of one '+n,t.pricePerUnit||'')}</label></div>
      <div class="plib-acts">${stop?'':`${one?'':`<span class="plib-seg" role="group" aria-label="${_plibEsc(n)}: sizes"><button data-k="trsize" data-v="${i}|" aria-pressed="${!t.bySize}">Same for all sizes</button><button data-k="trsize" data-v="${i}|1" aria-pressed="${!!t.bySize}">By size</button></span>`}<button data-k="trdel" data-v="${i}" aria-label="Remove ${_plibEsc(n)}">Remove</button>`}<span class="${gone?'plib-from':'plib-mute'}">${gone?'This item is not in the Store any more.':_plibEsc(_plibItStock(t.itemCode))}</span></div>
      ${t.bySize?`<div class="plib-tz"><p class="plib-mute">Fill only the sizes that differ. 0 means that size does not use it.</p><div class="plib-tw"><table class="plib-t"><thead><tr><th>Size</th><th>Store item</th><th>For one piece</th></tr></thead><tbody>${zs.map(z=>{
        const s=t.bySize[z]||{},own='itemCode' in s&&s.itemCode!==t.itemCode,x=trimFor(t,z),dq=s.qtyPerPiece!==undefined&&(s.qtyPerPiece===null||x.qtyPerPiece!==trimEach(t));
        return`<tr${own||dq?' class="on"':''}><th scope="row">${_plibEsc(z)}${made.includes(z)?'':'<small class="plib-mute">Not made now</small>'}</th><td>${box(i,z,'item',`${n}, size ${z}: store item`,own?_plibItLabel(s):'',_plibItLabel(t),pick)}${own?`<label class="plib-tp"><span>Price of one, Rs</span>${box(i,z,'price',`${s.itemName||n}: price of one`,s.pricePerUnit||'')}</label>`:''}</td><td>${box(i,z,'qty',`${n}, size ${z}: for one piece`,dq?s.qtyPerPiece:'',trimEach(t))}</td></tr>`;}).join('')}</tbody></table></div></div>`:''}</li>`;
  };
  const cost=trimCost(_plibTrimClean(L));
  return`${it.trimsOther?`<div class="plib-note warn">These trims were saved for "${_plibEsc(it.trims.name)}", which uses the same code.${stop?'':' <button data-k="trown">They are right for this product</button>'}</div>`:''}${T.more?`<p class="plib-note">Several trim lists are saved under ${_plibEsc(it.code)}. The Store uses this one, so this is the one you change.</p>`:''}
    ${L.length?`<ul class="plib-ul plib-trs">${L.map(line).join('')}</ul>`:`<p class="plib-mute">${_plibCap(it)?'A cap needs no trims.':'No trims yet.'}</p>`}${_plib.itErr?'<p class="plib-note bad">The items of the Store could not be loaded. <button data-k="tritems">Try again</button></p>':''}
    <div class="plib-acts">${stop?'':`<button data-k="tradd">Add a trim</button>`}${cost?`<span class="plib-mute">Trims for one piece: Rs ${cost}</span>`:''}</div>
    <datalist id="plib-l-item">${_plibItems().map(i=>`<option value="${_plibEsc(_plibItLabel({itemCode:i.code,itemName:i.name}))}">`).join('')}</datalist>
    <p class="plib-mute">${isNew?'They are saved when you create the product.':'A change applies from the next PO. Trims need no approval.'}</p>`;
}

/* ── the Trims tab ── */
const _PLIB_TSHOW=[['','All products'],['no','No trims yet'],['size','Trims by size']];
function _plibTrimLink(item,q,show){const p=new URLSearchParams();if(show)p.set('show',show);if(q)p.set('q',q);const s=p.toString();return'#library/trims'+(item?'/'+encodeURIComponent(item):'')+(s?'?'+s:'');}
const _plibTrimUse=it=>new Set((it.trims&&!it.trimsOther?it.trims.items:[]).flatMap(t=>[t,...Object.values(t.bySize||{})]).filter(x=>x.qtyPerPiece!==0).map(x=>x.itemCode));
function _plibTrimsTab(M,item){
  if(!_plibD.trims)return`<p class="plib-empty">${_plibRun?'Loading the trims.':'The trims have not loaded.'}</p>`;
  const r=_plib.r,q=(r.q||'').trim().toLowerCase(),show=r.show||'',names={},use={},all=_plibBest(M.items.filter(i=>i.code&&!i.ret&&i.group!==_PLIB_OLD&&(!_plibCap(i)||i.trims))),U=new Map(all.map(i=>[i,_plibTrimUse(i)]));
  all.forEach(i=>{U.get(i).forEach(c=>{use[c]=(use[c]||0)+1;});if(i.trims)i.trims.items.forEach(t=>[t,...Object.values(t.bySize||{})].forEach(x=>{names[x.itemCode]=x.itemName||x.itemCode;}));});
  const has=i=>U.get(i).size>0,L=all.filter(i=>(!item||U.get(i).has(item))&&(show!=='no'||!has(i))&&(show!=='size'||has(i)&&i.trims.items.some(trimSized))&&(!q||i.text.includes(q)||[...U.get(i)].some(c=>(c+' '+names[c]).toLowerCase().includes(q))));
  L.sort((a,b)=>has(a)-has(b));   // the order inside stays: best sellers first
  const none=all.filter(i=>!has(i)).length,items=Object.keys(use).sort((a,b)=>use[b]-use[a]||(a<b?-1:1));if(item&&!use[item])items.unshift(item);
  return`<div class="plib-bar"><select id="plib-ts-show" data-ts="show" aria-label="Which products">${_PLIB_TSHOW.map(([k,l])=>`<option value="${k}"${k===show?' selected':''}>${l}</option>`).join('')}</select><select id="plib-ts-item" data-ts="item" aria-label="Trim item"><option value="">Any trim item</option>${items.map(c=>`<option value="${_plibEsc(c)}"${c===item?' selected':''}>${_plibEsc(names[c]||c)} (${_plibNum(use[c]||0)})</option>`).join('')}</select>
      <span class="plib-mute" role="status">${_plibWords(L.length,'product')}. ${none?_plibWords(none,'product')+(none===1?' has':' have')+' no trims yet, shown first.':'Every product has its trims.'}</span></div>
    <div class="plib-tt"><div>${L.length?`<ol class="plib-rows tr">${L.slice(0,_plib.n).map(it=>_plibRow(it,`<span class="c">${has(it)?_plibEsc(trimSay(it.trims.items)):_plibTag(it.trimsOther?`Saved for "${it.trims.name}"`:'No trims yet','warn')}</span><span class="btn2" aria-hidden="true">${has(it)?'Change':it.trimsOther?'Look':'Add trims'}</span>`,'','trims')).join('')}</ol>${_plibMore(L)}`:'<p class="plib-empty">No product matches.</p>'}</div>
    <aside class="plib-box" aria-label="Trim items"><h2>Trim items</h2><p class="plib-mute">Press one to see its products.</p>${_plib.itErr?'<p class="plib-note bad">How many are in the Store could not be loaded. <button data-k="tritems">Try again</button></p>':''}
      <ul class="plib-ul">${items.map(c=>`<li><a href="${_plibEsc(_plibTrimLink(c===item?'':c,r.q,''))}"${c===item?' aria-current="true"':''}><b>${_plibEsc(names[c]||c)}</b><small>${_plibEsc(c)}${_plibItem(c)?', '+_plibEsc(_plibItStock(c)):_plibItems().length?', not in the Store any more':''}</small></a><span>${_plibWords(use[c]||0,'product')}</span></li>`).join('')||'<li class="plib-mute">None is used yet.</li>'}</ul></aside></div>`;
}
document.addEventListener('change',e=>{   // the two lists above the products
  const k=e.target.dataset&&e.target.dataset.ts,r=_plib.r;if(!k)return;
  location.hash=_plibTrimLink(k==='item'?e.target.value:r.a[0],r.q,k==='show'?e.target.value:r.show);
});

/* ── one product for Raees: picture, name, code, sizes and trims, nothing else ── */
function _plibTrimPage(M,id){
  const it=M.by.get(id);
  if(!it||!it.code)return`<p class="plib-empty">${!_plibD.art||!_plibD.shop?'This product is not in what has loaded so far.':'There is no product with the code '+_plibEsc(id)+'.'} <a href="#library/trims">See all products</a></p>`;
  const log=(it.tpl?it.tpl.log:[]).slice().reverse();
  return`<article class="plib-page tr"><div class="plib-side"><div class="plib-pics" data-p="${_plibEsc(it.id)}">${_plibPic(it,900)}</div></div>
    <div class="plib-main"><header data-p="head"><h2>${_plibEsc(it.name)}</h2><p><span class="plib-cd">${_plibEsc(it.code)}</span><span>${it.made.length?'Sizes: '+_plibEsc(it.made.join(' ')):'No sizes known yet'}</span></p></header>
    ${_plibBox('trims','Trims for one piece',_plibTrimBox(it,_plibView(it)))}${_plibBox('log','Changes to the trims',log.length?`<ul class="plib-ul">${log.slice(0,8).map(l=>_plibLog(l)).join('')}</ul>`:'<p class="plib-mute">Nothing was changed here yet.</p>')}</div></article>`;
}

/* product-library-load.js: the Product Library, loading approved tags from a file (loads after js/product-library-new.js). Owners only, #library/tags/load.
   The file (docs/claude/product-library.md, "Loading tags from a file") holds, per product, its code, its Shopify id and the details to set.
   The check reads what the library already has and writes nothing. The load is _plibWrite, one product at a time, as a save by hand. What a person saved
   stays unless its box is ticked. Loading twice, or again after a stop, does only what is left. It never approves, and never touches a draft. */
const _PLIB_LD_PLACE=['group','kind','style'],_PLIB_LD_MAX=2*1048576;
const _plibLdPre=c=>/^[A-Z]+/.exec(c)[0];

/* ── the file ── */
// What is wrong with one value, or ''. Only words that this library has now are taken.
function _plibLdBad(f,v,set){
  const text=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=160,no=`${_PLIB_F[f]||f} ${JSON.stringify(v)} is not known here`;
  if(f==='seasons')return Array.isArray(v)&&v.length&&new Set(v).size===v.length&&v.every(x=>_plibSeasons().some(s=>s.id===x))?'':no;
  if(_PLIB_LD_PLACE.includes(f)){   // the first of the three that is wrong is named
    const g=Object.keys(_PLIB_TREE).includes(set.group),k=g&&Object.keys(_PLIB_TREE[set.group]).includes(set.kind);
    return(f==='group'?g&&(k||'kind' in set):f==='kind'?k||g===false&&'group' in set:!k?'group' in set||'kind' in set:_plibList(set.group+' > '+set.kind).some(o=>o.id===v))?'':no;
  }
  if(f==='colour')return text(v)?'':no;
  if(f==='family')return typeof v==='string'&&/^[A-Z]{2,3}\d{3,}(-[TB])?\.[a-z0-9-]{1,40}$/.test(v)?'':no;
  const k=f.startsWith('tags.')&&f.slice(5);if(!k||!Object.keys(_PLIB_TAGS).includes(k))return`"${f}" is not a detail that can be loaded`;
  return v!==null&&_plibStr(_plibClean(f,v))===_plibStr(v)&&(!Array.isArray(v)||_plibStr(_plibLed(k,v))===_plibStr(v))?'':no;
}
// The products in the file, {id,code,title,set:{field:value}}, or an error that says what is wrong. All or nothing.
function _plibLdRead(text){
  const is=x=>!!x&&typeof x==='object'&&!Array.isArray(x),bad=[];let d;
  try{d=JSON.parse(text);}catch(e){throw _plibStop('This file cannot be read. It is damaged, or not a tag file.');}
  if(!is(d)||d.type!=='groovy-product-tags'||!Array.isArray(d.products)||!d.products.length)throw _plibStop('This is not a tag file for the Product Library.');
  if(d.v!==1)throw _plibStop('This tag file is of a newer kind. Refresh the app first.');
  const L=d.products.map((p,i)=>{
    const m=is(p)&&typeof p.code==='string'&&_plibCode(p.code),who=m?p.code:'Product '+(i+1);
    if(!m||m[1]!==p.code||typeof p.id!=='string'||!/^\d{5,20}$/.test(p.id)||typeof p.title!=='string'||!p.title.trim()||p.title.length>300||!is(p.set)){bad.push(who+': the code, the Shopify number, the name or the details are missing');return null;}
    const set=Object.create(null);Object.keys(p.set).forEach(f=>{if(f==='tags'&&is(p.set.tags))Object.keys(p.set.tags).forEach(k=>{set['tags.'+k]=p.set.tags[k];});else set[f]=p.set[f];});
    Object.keys(set).forEach(f=>{const e=_plibLdBad(f,set[f],set);if(e)bad.push(who+': '+e);});
    return{id:p.id,code:p.code,title:p.title.trim(),set};
  });
  if(bad.length)throw _plibStop(`${_plibWords(bad.length,'mistake')} in this file, so nothing was taken from it. ${bad.slice(0,5).join('. ')}.${bad.length>5?' And more.':''}`.slice(0,1500));
  return L;
}

/* ── the check: what would change. It writes nothing ── */
const _plibLdWait=()=>{const D=_plibD||{P:{}},l=['art','shop','sea','tg'].filter(k=>!D[k]||D.P[k]&&D.P[k].err);return l.length?`${l.map(k=>_PLIB_PARTS[k]).join(', ')} did not load. Press Refresh first.`:'';};
function _plibLdSkip(M,p,twice){   // why this product cannot be loaded, or ''
  const it=M.by.get(p.code),a=it&&it.a,s=it&&it.s;
  if(twice)return'The file has this code or this Shopify number more than once.';
  if(!it)return'The library has no product with this code.';
  const ids=[...new Set([...(s&&s.ids||[]),...Object.values(it.v).flat().map(x=>x.product_id),a&&a.shopifyProductId].filter(Boolean).map(String))];
  if(ids.length&&!ids.includes(p.id))return`On Shopify this code belongs to another product: "${s&&s.titles[0]||it.name}".`;
  if(!ids.length&&!it.real.some(n=>_plibSame(n,p.title)))return`Here this code is "${it.name}".`;
  if(it.two&&!(a&&(a.log||[]).length))return`Two names use this code: ${it.two.map(n=>'"'+n[1]+'"').join(' and ')}. Open it and save it once, then load again.`;
  return'';
}
function _plibLdCheck(list,use){   // use: the conflicts where the file wins, 'CODE|field'
  const M=_plibModel(),R={go:[],same:[],skip:[],clash:[]},n={},fam={};
  list.forEach(p=>{[p.id,p.code].forEach(x=>{n[x]=(n[x]||0)+1;});const i=M.by.get(p.code),f=p.set.family;if(f&&i&&i.family)(fam[f]=fam[f]||new Set()).add(i.family);});
  list.forEach(p=>{
    const why=_plibLdSkip(M,p,n[p.id]>1||n[p.code]>1);if(why)return R.skip.push({p,why});
    const it=M.by.get(p.code),a=it.a,want={},set=Object.assign({},p.set),has=fam[set.family];let left=0;
    if(set.seasons)set.seasons=_plibSeasons().map(s=>s.id).filter(s=>set.seasons.includes(s));
    if(has&&has.size===1)set.family=[...has][0];   // these colours are joined already: the others go to the same group
    const now=f=>_plibRaw(a,f),differs=f=>_plibStr(now(f))!==_plibStr(set[f]);
    const mine=f=>_plibStr(now(f))!=='null'||!!a&&(a.log||[]).some(l=>l.f===f)||f==='family'&&!!has&&has.size>1&&!has.has(set.family);   // saved here, or emptied by a person
    const put=(key,fs)=>{   // fs go together: the category, its sub-category and style, else one detail
      const d=fs.filter(differs);if(!d.length)return;
      if(d.some(mine)){const id=p.code+'|'+key;R.clash.push({id,p,f:key,was:d.map(f=>_plibSay(f,now(f))).join(', '),file:d.map(f=>_plibSay(f,set[f])).join(', '),use:use.has(id)});if(!use.has(id)){left++;return;}}
      d.forEach(f=>{want[f]=[now(f),set[f]];});
    };
    put('group',_PLIB_LD_PLACE.filter(f=>f in set));
    Object.keys(set).filter(f=>!_PLIB_LD_PLACE.includes(f)).forEach(f=>put(f,[f]));
    if(Object.keys(want).length)R.go.push({p,code:p.code,name:it.name,want,fresh:!a});else if(!left)R.same.push(p);
  });
  return R;
}

/* ── the load ── */
async function plibLoadTags(){   // gives the products that were not loaded, by name
  const L=_plib.ld,who=session.u,bad=[],tried=new Set(),{go}=_plibLdCheck(L.list,L.use),pre=new Set();
  // The first new record of each code letters goes ahead: it moves the counter for the next new code, so the others find nothing to change there.
  const first=go.filter(j=>j.fresh&&!pre.has(_plibLdPre(j.code))&&pre.add(_plibLdPre(j.code))),rest=go.filter(j=>!first.includes(j)),cut=l=>l.length?[l.slice(0,10),...cut(l.slice(10))]:[];
  L.run={n:go.length,done:0,ok:0};L.end=null;_plibPaint();
  for(const part of [...cut(first),...cut(rest)]){
    if(L.stop||!_plibOwner()||session.u!==who)break;
    let lost=0;
    await Promise.all(part.map(async j=>{
      const r=await _plibWrite([{code:j.code,name:j.name,want:j.want}],true);tried.add(j.code);L.run.done++;
      if(r.ok)L.run.ok++;else{if(/connection/i.test(r.err||''))lost++;bad.push(`${j.name} (${j.code}): ${r.err?r.err.replace(' Your changes are kept here.',''):'someone changed '+r.clash.map(c=>_PLIB_F[c.f].toLowerCase()).join(', ')+' meanwhile. Nothing was saved.'}`);}
    }));
    _plibPaint();
    if(lost===part.length)break;   // the connection is gone: the rest would only wait
  }
  L.end={ok:L.run.ok,bad,left:go.length-tried.size};L.run=null;L.stop=false;_plibKeep();_plibPaint();
  return bad;
}
async function _plibLdFile(file){
  _plib.ld={name:file.name,busy:true};_plibPaint();const L=_plib.ld;
  try{
    if(file.size>_PLIB_LD_MAX)throw _plibStop('This file is too large to be a tag file.');
    const text=await file.text();await _plibLoad();   // what others saved in the last minutes too
    const wait=_plibLdWait();if(wait)throw _plibStop(wait);
    Object.assign(L,{list:_plibLdRead(text),use:new Set()});
  }catch(e){L.err=e.say||'This file could not be opened.';if(!e.say)console.warn('[library] file:',e);}
  L.busy=false;_plibPaint();
}
Object.assign(_PLIB_DO,{
  ldstop(){if(_plib.ld.run)_plib.ld.stop=true;},
  async ldgo(){const L=_plib.ld,n=_plibLdWait()?0:_plibLdCheck(L.list,L.use).go.length;if(!n||L.run||!_plibOwner())return;
    if(!await poAsk(`Load the tags of ${_plibWords(n,'product')} into the library?`,{ok:'Load them',no:'Go back'})||L.run||_plib.ld!==L)return;
    await plibLoadTags();showToast(_plibWords(L.end.ok,'product')+' loaded.',L.end.ok<n);}
});

/* ── the page ── */
function _plibLdTab(){
  const L=_plib.ld||{},E=_plibEsc,off=L.busy||L.run,wait=L.list?_plibLdWait():'',R=L.list&&!wait?_plibLdCheck(L.list,L.use):null,end=L.end;
  const link=p=>`<a class="plib-who" href="${_plibHref('p',p.code)}"><span><b>${E(p.title)}</b><small>${E(p.code)}</small></span></a>`,few=(l,row)=>l.slice(0,_plib.n).map(row).join('')+(l.length>_plib.n?`<li class="plib-more"><button data-k="more">Show more</button><span class="plib-mute">${_plib.n} of ${_plibNum(l.length)}</span></li>`:'');
  const news=R?[...new Set(R.go.filter(j=>j.fresh).map(j=>_plibLdPre(j.code)))].sort():[],nn=R?R.go.filter(j=>j.fresh).length:0;
  const said=want=>{const f=Object.keys(want),t=f.filter(x=>x.startsWith('tags.')).length;return[...new Set(f.filter(x=>!x.startsWith('tags.')).map(x=>_PLIB_LD_PLACE.includes(x)?'Category':_PLIB_F[x]))].concat(t?_plibWords(t,'tag'):[]).join(', ');};
  const box=(id,title,l,html)=>l.length?`<section class="plib-box"><h2 id="plib-ld-${id}">${title}: ${_plibNum(l.length)}</h2>${html}</section>`:'';
  return`<p class="plib-crumb"><a href="${_plibHref('tags')}">Tags</a> <span aria-hidden="true">/</span> <b>Load from a file</b></p>
    <section class="plib-box"><h2>Load approved tags from a file</h2><p class="plib-mute">First you see what would change. Nothing is saved until you press Load. It fills seasons, categories, colours and tags. It does not approve a product for POs, and Shopify is not changed.</p>
    <div class="plib-acts plib-ja"><label class="plib-up${off?' off':''}">${L.list?'Choose another file':'Choose the file'}<input type="file" id="plib-ld-f" data-n="load" accept=".json,application/json"${off?' disabled':''}></label>${L.name?`<span>${E(L.name)}</span>`:''}${L.busy?'<span class="plib-mute" role="status">Checking</span>':''}</div>
    ${L.err||wait?`<p class="plib-note bad" role="alert">${E(L.err||wait)}</p>`:''}
    ${end?`<div class="plib-note${end.bad.length||end.left?' bad':''}" role="status"><b>${_plibWords(end.ok,'product')} loaded.</b>${end.left?` ${_plibNum(end.left)} not tried yet. Press Load to go on.`:''}${end.bad.length?` ${_plibNum(end.bad.length)} not loaded:<ul>${end.bad.map(x=>`<li>${E(x)}</li>`).join('')}</ul>`:''}</div>`:''}
    ${R?`<dl class="plib-dl plib-ldn">${[['Will change',R.go.length],['Already the same',R.same.length],['Skipped',R.skip.length],['Saved differently here',R.clash.length]].map(([t,n])=>`<div><dt>${t}</dt><dd>${_plibNum(n)}</dd></div>`).join('')}</dl>
    ${nn?`<p class="plib-say">${_plibWords(nn,'product')} of these ${nn===1?'has':'have'} no record yet. ${nn===1?'It gets':'They get'} one, and then Pattern Hub shows ${nn===1?'it':'them'} too. Next new ${news.length===1?'code':'codes'} after that: ${E(news.map(p=>plibNextCode(p).code).join(', '))}.</p>`:''}
    ${L.run?`<p role="status"><b>Loading ${_plibNum(L.run.done)} of ${_plibNum(L.run.n)}</b></p><progress class="plib-pr" max="${L.run.n}" value="${L.run.done}" aria-label="Products loaded"></progress><div class="plib-acts"><button data-k="ldstop"${L.stop?' disabled':''}>${L.stop?'Stopping':'Stop'}</button></div>`
      :`<div class="plib-acts"><button class="key" data-k="ldgo"${R.go.length?'':' disabled'}>${R.go.length?'Load '+_plibWords(R.go.length,'product'):'Nothing left to load'}</button></div>`}`:''}</section>
    ${R?`${box('c','Saved differently here',R.clash,`<p class="plib-mute">What is saved here stays. Tick a line to take the file's value.</p><div class="plib-tw"><table class="plib-t plib-ldc"><thead><tr><th>Product</th><th>Detail</th><th>Saved here</th><th>In the file</th><th>Use the file</th></tr></thead><tbody>${R.clash.slice(0,_plib.n).map(c=>`<tr><td>${link(c.p)}</td><td>${_PLIB_F[c.f]}</td><td>${E(c.was)}</td><td>${E(c.file)}</td><td><label class="plib-tk"><input type="checkbox" id="plib-ld-${E(c.id)}" data-n="ldt" data-i="${E(c.id)}" aria-label="Use the file for ${E(_PLIB_F[c.f].toLowerCase()+' of '+c.p.title)}"${c.use?' checked':''}${L.run?' disabled':''}></label></td></tr>`).join('')}</tbody></table></div>${_plibMore(R.clash)}`)}
    <div class="plib-cols">${box('s','Skipped',R.skip,`<ul class="plib-ul plib-ldl">${few(R.skip,x=>`<li>${link(x.p)}<span>${E(x.why)}</span></li>`)}</ul>`)}
    ${box('g','Will change',R.go,`<ul class="plib-ul plib-ldl">${few(R.go,j=>`<li>${link(j.p)}<span>${E(said(j.want))}${j.fresh?' <span class="plib-tag">New record</span>':''}</span></li>`)}</ul>`)}
    ${box('o','Already the same',R.same,`<ul class="plib-ul plib-ldl">${few(R.same,p=>`<li>${link(p)}</li>`)}</ul>`)}</div>`:''}`;
}

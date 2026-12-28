/* product-library-fill.js: the Product Library, choosing instead of typing, and "Fill one by one" (loads after the other product-library files).
   The choices of a detail are made in one place, _plibPicks, for the product page, New product and "Fill one by one" (#library/fill/fab).
   Nothing here writes by itself: a choice is a draft on this device until plibSave (js/product-library-edit.js) has saved it. */

/* ── the choices: [{v: the value, t: its name, s: a short note, dot}]. The most likely ones first. Their order never depends on what is chosen now ── */
const _plibNorm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
// Two spellings of one word: at most this many letters different (added, left out or swapped).
function _plibNear(a,b){
  const max=Math.min(a.length,b.length)<6?1:2;if(Math.abs(a.length-b.length)>max)return false;
  let p=Array.from({length:b.length+1},(x,i)=>i);
  for(let i=1;i<=a.length;i++){const q=[i];for(let j=1;j<=b.length;j++)q[j]=Math.min(p[j]+1,q[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=q;}
  return p[b.length]<=max&&(a.match(/\d+/g)||[]).join()===(b.match(/\d+/g)||[]).join();   // 220 and 280 gsm are two fabrics
}
/* What is used on the products, counted once for each list of products: fab = {spelling-free name:{t:the usual spelling, n, kinds:{T-shirts:3}}}, sizes = {T-shirts:{'S M L':4}}. */
function _plibUsed(M){
  if(M.used)return M.used;
  const fab={},sizes={},vend={},names={};
  M.items.forEach(i=>{
    (i.a&&i.a.fabricTypes&&i.a.fabricTypes.length?i.a.fabricTypes:i.po.fab?[i.po.fab]:[]).forEach(x=>{const k=_plibNorm(x),o=fab[k]=fab[k]||{n:0,kinds:{}},w=names[k]=names[k]||{};if(!k)return;o.n++;o.kinds[i.kind]=(o.kinds[i.kind]||0)+1;w[x]=(w[x]||0)+1;});
    if(i.code&&!i.ret&&i.made.length){const s=sizes[i.kind]=sizes[i.kind]||{},z=_PLIB_MADE.filter(z=>i.made.includes(z)).join('|');if(z)s[z]=(s[z]||0)+1;}
    Object.entries(i.a&&i.a.work||{}).forEach(([k,x])=>{const n=(x.vendor||'').trim();if(n){vend[k]=vend[k]||{};vend[k][n]=(vend[k][n]||0)+1;}});
  });
  M.fabs.forEach(x=>{const k=_plibNorm(x);if(k&&!fab[k])fab[k]={n:0,kinds:{}};if(k)(names[k]=names[k]||{})[x]=names[k][x]||0;});delete fab[''];
  const top=o=>Object.keys(o||{}).sort((a,b)=>o[b]-o[a]||(a<b?-1:1));
  Object.keys(fab).forEach(k=>{fab[k].t=top(names[k])[0];});
  return M.used={fab,sizes,vend,top};
}
const _PLIB_COMBO=[[],['printing'],['embroidery'],['dye'],['printing','embroidery'],['printing','dye'],['embroidery','dye'],['printing','embroidery','dye'],['sublimation'],['printing','sublimation'],['embroidery','sublimation'],['sublimation','dye']];
function _plibVendors(M,k){const std=_PLIB_WORK.find(w=>w[0]===k)[2],U=_plibUsed(M);return[...new Set([...U.top(U.vend[k]),std])].slice(0,5);}
function _plibPicks(f,it,v){
  const M=_plibModel(),U=_plibUsed(M),out=[],seen=new Set(),add=(k,x)=>{if(k&&!seen.has(k)){seen.add(k);out.push(x);}},fam=_plibFam(it).filter(i=>i!==it),has=(i,g)=>{const x=_plibRaw(i.a,g);return _plibStr(x)==='null'?null:x;};
  if(f==='fabricTypes'){
    const F=x=>{const k=_plibNorm(x);return U.fab[k]?U.fab[k].t:x;},put=(x,s)=>add(_plibNorm(x),{v:[F(x)],t:F(x),s}),q=_plib.fq.trim(),n=_plibNorm(q),all=Object.keys(U.fab);
    if(n){
      const hit=k=>U.fab[k].t.toLowerCase().includes(q.toLowerCase())||k.includes(n),L=all.filter(hit).sort((a,b)=>b.startsWith(n)-a.startsWith(n)||U.fab[b].n-U.fab[a].n),near=all.filter(k=>k!==n&&!hit(k)&&_plibNear(k,n));
      if(U.fab[n])put(U.fab[n].t,'');near.forEach(k=>put(U.fab[k].t,'Do you mean this one?'));L.forEach(k=>put(U.fab[k].t,''));out.splice(9);
      if(!U.fab[n])out[Math.min(out.length,8)]={v:[q],t:q,s:'Add it as a new one',add:true};
      return out;
    }
    if(it.po.fab)put(it.po.fab,'From '+it.po.id);
    fam.forEach(i=>(has(i,f)||[]).forEach(x=>put(x,'From the other colours')));
    all.filter(k=>U.fab[k].kinds[v.kind]).sort((a,b)=>U.fab[b].kinds[v.kind]-U.fab[a].kinds[v.kind]||U.fab[b].n-U.fab[a].n).forEach(k=>put(U.fab[k].t,_plibWords(U.fab[k].kinds[v.kind],'product')+' in '+v.kind));
    all.sort((a,b)=>U.fab[b].n-U.fab[a].n).forEach(k=>put(U.fab[k].t,U.fab[k].n?_plibWords(U.fab[k].n,'product'):''));
    return out.slice(0,9);
  }
  if(f==='work')return[..._PLIB_COMBO,...v.work&&!_PLIB_COMBO.some(l=>_plibPicked('work',Object.fromEntries(l.map(k=>[k,1])),v.work))?[_PLIB_WORK.map(k=>k[0]).filter(k=>v.work[k])]:[]].map(l=>({v:Object.fromEntries(l.map(k=>[k,{vendor:v.work&&v.work[k]&&v.work[k].vendor.trim()||_plibVendors(M,k)[0]}])),t:_plibWorkText(Object.fromEntries(l.map(k=>[k,1]))),s:''}));
  if(f==='sizes'){
    if(v.kind==='Headwear')return[{v:['One size'],t:'One size',s:''}];
    U.top(U.sizes[v.kind]).filter(z=>!z.includes('One')).slice(0,4).forEach(z=>add(z,{v:z.split('|'),t:_plibRange(z.split('|')),s:_plibWords(U.sizes[v.kind][z],'product')+' in '+v.kind}));
    [['S','M','L','XL'],['XS','S','M','L','XL','2XL']].forEach(l=>add(l.join('|'),{v:l,t:_plibRange(l),s:''}));return out.slice(0,4);
  }
  if(f==='seasons'){
    const S=_plibSeasons().map(s=>s.id),put=(l,s)=>add(S.filter(x=>l.includes(x)).join(),{v:S.filter(x=>l.includes(x)),t:_plibSaySeas(l),s});
    fam.forEach(i=>{const x=has(i,f);if(x)put(x,'From the other colours');});put(S,'');if(S.length===4){put([S[0],S[1]],'');put([S[2],S[3]],'');}
    return out;
  }
  const own=(it.name||v.name||'').split('|')[1];[own&&own.trim(),it.colour].filter(Boolean).forEach(x=>add(_plibNorm(x),{v:x,t:x,s:'',dot:_PLIB_DOT[x]}));   // the colour
  Object.keys(_PLIB_DOT).forEach(x=>add(_plibNorm(x),{v:x,t:x,s:'',dot:_PLIB_DOT[x]}));return out;
}
const _plibPicked=(f,a,b)=>f==='colour'?_plibNorm(a)===_plibNorm(b):f==='work'?!!b&&Object.keys(a).sort().join()===Object.keys(b).sort().join():f==='fabricTypes'?b.some(x=>_plibNorm(x)===_plibNorm(a[0])):_plibStr(a)===_plibStr(b);
function _plibOpts(f,{it,v,off}){   // the choices as buttons. In "Fill one by one" the first nine have a key
  const key=_plib.r.tab==='fill';if(off)return'';
  return`<div class="plib-opts" data-f="${f}">${_plibPicks(f,it,v).map((o,i)=>`<button id="plib-o-${i}" data-k="pick" data-v="${f}|${i}" aria-pressed="${_plibPicked(f,o.v,v[f])}"${o.add?' class="add"':''}>${key&&i<9?`<kbd>${i+1}</kbd>`:''}${o.dot?`<i class="plib-dot" style="background:${o.dot}"></i>`:''}<span>${_plibEsc(o.t)}${o.s?`<small>${_plibEsc(o.s)}</small>`:''}</span></button>`).join('')}</div>`;
}
const _plibFromSay=(v,f)=>v.sug[f]?`<p class="plib-from">${v.sug[f]==='the other colours'?'From the other colours':'From '+_plibEsc(v.sug[f])}. Not saved yet.</p>`:'';
function _plibFabPick(X){
  const {it,v,off}=X,L=v.fabricTypes.filter(x=>x.trim()),po=it.po,none=po.other?`The last PO under this code is for "${_plibEsc(po.other.name)}", so nothing is taken from it.`:'';
  const seen=off?[]:_plibPicks('fabricTypes',it,v),rest=L.filter(x=>!seen.some(o=>_plibPicked('fabricTypes',o.v,[x])));   // a chosen one that is not among the buttons
  return`${rest.length?`<ul class="plib-got">${rest.map(x=>`<li><b>${_plibEsc(x)}</b>${off?'':`<button data-k="nofab" data-v="${_plibEsc(x)}" aria-label="Remove ${_plibEsc(x)}">Remove</button>`}</li>`).join('')}</ul>`:''}${none&&!L.length?`<p class="plib-mute plib-why">${none}</p>`:''}${_plibOpts('fabricTypes',X)}
    ${off||!L.length?'':`<div class="plib-fab2">${_plibFromSay(v,'fabricTypes')}<button data-k="fab2" aria-pressed="${!!_plib.fab2}">${_plib.fab2?'Press the second one':'It has a second fabric'}</button></div>`}
    ${off?'':`<label class="plib-f plib-find"><span>Search all fabrics, or type a new one</span><input type="search" id="plib-fq" data-n="fq" value="${_plibEsc(_plib.fq)}" autocomplete="off" maxlength="80"></label>`}`;
}
function _plibWorkPick(X){
  const {M,it,v,off,dis,field}=X,po=it.po;
  return`${_plibOpts('work',X)}${off?`<b>${v.work?_plibEsc(_plibWorkText(v.work)):'Not known'}</b>`:''}${_plibFromSay(v,'work')||(!v.work&&po.unsure?`<p class="plib-mute">${_plibEsc(po.id)} says printing or embroidery, not which one.</p>`:'')}
    <div class="plib-form">${_PLIB_WORK.filter(k=>v.work&&v.work[k[0]]).map(([k,l])=>field('work.'+k,l+': who does it?',`<div class="plib-vend">${off?'':_plibVendors(M,k).map(x=>`<button data-k="vend" data-v="${_plibEsc(k+'|'+x)}" aria-pressed="${x===v.work[k].vendor.trim()}">${_plibEsc(x)}</button>`).join('')}<input id="plib-e-v${k}" data-e="work" data-i="${k}" aria-label="${l} vendor" placeholder="Another vendor" value="${_plibEsc(_plibVendors(M,k).includes(v.work[k].vendor.trim())?'':v.work[k].vendor)}" autocomplete="off" maxlength="80"${dis}></div>`,'w')).join('')}</div>`;
}
// The category: first the big group, then what it is. Pressed, not looked up in a long list.
function _plibKindPick(it,v,isNew,dis){
  const can=([g,k])=>_PLIB_KINDS.some(r=>r[1]===g&&r[2]===k)&&![_PLIB_OLD,'Sets'].includes(g),K=[...Object.entries(_PLIB_TREE).flatMap(([g,x])=>Object.keys(x).map(k=>[g,k])),['Sets','Co-ord sets']].filter(k=>!isNew||can(k));
  if(v.kind&&!K.some(k=>k[0]===v.group&&k[1]===v.kind))K.push([v.group,v.kind]);
  const at=_plib.cg&&_plib.cg.id===it.id?_plib.cg.g:v.group||'Tops';
  return`<div class="plib-cks sm" role="group" aria-label="Group">${[...new Set(K.map(k=>k[0]))].map(g=>`<button class="t" data-k="cg" data-v="${_plibEsc(g)}" aria-current="${g===at}"${dis}>${_plibEsc(g)}</button>`).join('')}</div><div class="plib-cks sm">${K.filter(k=>k[0]===at).map(([g,k])=>`<button data-k="kind" data-v="${_plibEsc(g+'|'+k)}" aria-pressed="${v.group===g&&v.kind===k}"${dis}>${_plibEsc(k)}</button>`).join('')}</div>`;
}

/* ── "Fill one by one": one product and one detail fill the window. Each answer is a draft at once, and is saved behind the next product ── */
const _PLIB_FILL=['pic','fab','colour','sizes','work','chart','trims','season','tags'],_PLIB_BULKED={season:'the seasons',tags:'a tag'};   // the second: what "Change several" on Products can set
const _plibGrpFill=()=>(_PLIB_CHECKS.find(c=>c[0]===_plib.r.a[0])||[])[3],_plibFillF=k=>_PLIB_CHECKS.find(c=>c[0]===k)[4];
const _plibFillMine=(k,f)=>k==='tags'?f==='style'||f.startsWith('tags.'):f===_plibFillF(k);   // is this field part of the detail that is asked for?
const _plibHot=i=>i.sold>0||_plibOpenPOs(i).length>0;   // it sells now, or it is being made
function _plibFillLinks(M,k){
  if(!_PLIB_FILL.includes(k)||!M.items.some(i=>i.miss.includes(k)))return'';
  return`<div class="plib-bar plib-say"><a class="btn2 key" href="#library/fill/${k}">Fill one by one</a>${_PLIB_BULKED[k]?`<button data-k="many" data-v="${k}">Fill many at once</button><span class="plib-mute">One by one: one press, then the next product. Many: tick products and set ${_PLIB_BULKED[k]} on all of them.</span>`:'<span class="plib-mute">One product at a time. One press saves it and shows the next.</span>'}</div>`;
}
// What will be asked: one question for each product. Colours that miss it are asked together when they share the detail.
function _plibFillList(M,k){
  const fam={},L=[];let two=0;
  _plibBest(M.items.filter(i=>i.code&&i.miss.includes(k))).forEach(i=>{
    if(i.two&&!(i.a&&(i.a.log||[]).length)||k==='trims'&&i.trimsOther){two++;return;}   // which of the two products is meant must be looked at first
    const x=i.family&&!['colour','pic'].includes(k)&&fam[i.family];if(x){x.ids.push(i.id);x.hot=x.hot||_plibHot(i);return;}
    const o={ids:[i.id],hot:_plibHot(i)};if(i.family)fam[i.family]=o;L.push(o);
  });
  return{k,L:L.sort((a,b)=>b.hot-a.hot),i:0,two,ok:new Set()};
}
const _plibFS={bad:new Map(),run:Promise.resolve(),n:0};   // what is still saving, and what was not saved: they stay when another detail or page is opened
const _plibFillIt=()=>{const q=_plib.q,u=q&&q.L[q.i];return u?_plibModel().by.get(u.ids[0]):null;};
// The answers that could not be saved, by name. They stay on this device.
function _plibFillBad(){const bad=[..._plibFS.bad].filter(([id,x])=>Object.keys(_plibDrafts()[id]||{}).some(f=>_plibFillMine(x.k,f)));return bad.length?`<div class="plib-note bad" role="alert"><b>${_plibWords(bad.length,'product')} not saved.</b> ${bad.slice(0,3).map(([id,x])=>`<a href="${_plibEsc(_plibHref('p',id,_PLIB_CHECKS.find(y=>y[0]===x.k)[3]))}">${_plibEsc(x.name)}</a>: ${_plibEsc(x.say)}`).join(' ')}${bad.length>3?` And ${bad.length-3} more.`:''} <button data-k="fagain">Try again</button></div>`:'';}
function _plibFill(M,k){
  if(!_plibD.art)return'<p class="plib-empty">The products have not loaded, so nothing can be filled now. Press Refresh.</p>';
  if(!_plib.q||_plib.q.k!==k)_plib.q=_plibFillList(M,k);
  const q=_plib.q,c=_PLIB_CHECKS.find(x=>x[0]===k),it=_plibFillIt(),n=q.L.length,g=_plibGrp(c[3]),d=it&&_plibDrafts()[it.id]||{},mine=Object.fromEntries(Object.entries(d).filter(([f])=>_plibFillMine(k,f)));
  const msg=_plibFillBad(),top=`<header class="plib-ftop" data-p="ftop"><a class="btn2" href="${_plibHref('missing',k)}">Close</a><b>${c[1]}</b><span class="plib-prog"><i style="width:${n?100*Math.min(q.i,n)/n:100}%"></i></span><span role="status">${it?`${_plibNum(q.i+1)} of ${_plibNum(n)}`:'The end'} <small>${_plibNum(q.ok.size)} saved${_plibFS.n?`, ${_plibFS.n} saving`:''}${it?`, ${_plibNum(n-q.i)} left`:''}</small></span></header>`;
  if(!it)return`<article class="plib-fill">${top}<div class="plib-empty" data-p="end">${msg}<h2>${n?'That was the last one.':'Nothing is missing here.'}</h2><p>${q.two?`${_plibWords(q.two,'product')} ${q.two===1?'was':'were'} left out, because the code or the trims belong to two products. Open ${q.two===1?'it':'them'} from the list.`:''}</p>${n?'<button data-k="fback">Back to the last one</button> ':''}<a class="btn2" href="${_plibHref('missing',k)}">See what is still missing</a></div></article>`;
  const X=_plibX(M,it),pan=k==='colour'?_PLIB_PTS.colour(X)+_plibOpts('colour',X):_PLIB_PTS[c[3]](X),ch=Object.keys(mine).length||Object.keys(X.v.sug).some(f=>_plibFillMine(k,f)),fact=[it.colour&&k!=='colour'&&['Colour',it.colour],['Pieces',_plibNum(it.pieces)],it.sold!==null&&['Sold in 28 days',_plibNum(it.sold)],_plibOpenPOs(it).length&&['Open PO',_plibNames(_plibOpenPOs(it))]].filter(Boolean);
  return`<article class="plib-fill">${top}<div class="plib-fb"><div class="plib-fpic" data-p="${_plibEsc(it.id)}">${_plibPic({code:it.code,img:X.pic},900)}</div>
    <div class="plib-fask"><header data-p="fhead"><h2>${_plibEsc(it.name)}</h2><p><span class="plib-cd">${_plibEsc(it.code)}</span>${_plibEsc(it.kind)}</p><dl class="plib-facts">${fact.map(([a,b])=>`<div><dt>${a}</dt><dd>${_plibEsc(b)}</dd></div>`).join('')}</dl>${_plibShared(_plibFillF(k)==='tags'?'style':_plibFillF(k))?_plibScope(it,mine):''}</header>
    <div class="plib-pan" id="plib-pan"><section data-p="pan" class="plib-g" data-gk="${k}"><h2 id="plib-qh" tabindex="-1">${k==='colour'?'Which colour?':k==='season'?'When do we sell it?':g[3]}</h2>${pan}</section></div></div></div>
    <footer class="plib-ff" data-p="ffoot">${msg}<div class="plib-acts"><button data-k="fback"${q.i?'':' disabled'}><kbd>&larr;</kbd>Back</button><button data-k="fskip"><kbd>S</kbd>Skip</button><button class="key" data-k="fnext"><kbd>Enter</kbd><span id="plib-fn">${ch?'Save and next':'Next'}</span></button></div></footer></article>`;
}
function _plibFillTo(i){   // another product of the row
  const q=_plib.q;q.i=Math.max(0,Math.min(q.L.length,i));_plib.fq='';_plib.fab2=false;_plibPaint();
  const e=document.getElementById('plib-pan'),h=document.getElementById('plib-qh');if(e)e.scrollTop=0;if(h)h.focus({preventScroll:true});   // no choice has the focus: Enter must not press one of the next product
}
async function _plibFillNext(){   // save what is chosen, behind the next product
  const q=_plib.q,k=q.k,u=q.L[q.i],it=_plibFillIt();if(!it)return;
  _plibTake(it);
  const d=_plibDrafts()[it.id]||{},mine=Object.keys(d).filter(f=>_plibFillMine(k,f)),wrong=_plibWrong(it,d),bad=mine.filter(f=>wrong[f]);if(!mine.length)return _plibFillTo(q.i+1);
  if(k==='work'&&d.work.v&&Object.values(d.work.v).some(x=>!x.vendor.trim()))return _plibSpot('work');
  if(bad.length){_plib.msg={code:it.id,left:Object.fromEntries(bad.map(f=>[f,wrong[f]]))};_plibPaint();return;}
  if(k==='chart'&&!await _plibChartAsk(d))return;
  if(_plib.one.has(it.id)&&u.ids.length>1){const rest=u.ids.splice(1);if(rest.length)q.L.splice(q.i+1,0,{ids:rest,hot:u.hot});}   // only this colour: the others are asked next
  _plibFillPut(it.id,k);_plibFillTo(q.i+1);
}
function _plibFillPut(id,k){   // one save after the other, in the order of the answers. The draft stays until it is saved, so nothing is lost
  const q=_plib.q,s=_plibFS,name=_plibGet(id).name;s.n++;s.bad.delete(id);
  s.run=s.run.then(async()=>{
    const it=_plibGet(id),d=it&&_plibDrafts()[id]||{},skip={};Object.keys(d).forEach(f=>{if(!_plibFillMine(k,f))skip[f]=_PLIB_OUT;});
    const r=Object.keys(d).length===Object.keys(skip).length?{ok:true}:await plibSave(id,false,!_plib.one.has(id),false,skip,true).catch(e=>{console.warn('[library] fill:',e);return{err:'It could not be saved.'};});
    s.n--;if(r.ok){if(q)q.ok.add(id);clearTimeout(s.t);s.t=setTimeout(_plibKeep,1500);}else s.bad.set(id,{k,name,say:r.clash?'someone changed it meanwhile. Open it to choose.':r.err});
    _plibPaint();
  });
}
function _plibPick(x){   // a choice is pressed: on a product it is chosen, in "Fill one by one" it is also the answer
  const [f,i]=x.split('|'),it=_plibCur(),v=it&&_plibView(it),o=v&&_plibPicks(f,it,v)[i];if(!o||_plibNoEdit(it))return;
  const fab=f==='fabricTypes',fill=_plib.r.tab==='fill',on=fab&&!fill&&!v.sug[f]&&_plibPicked(f,o.v,v[f]);   // a chosen fabric pressed again is taken away
  _plibSet(it,f,on?v[f].filter(x=>_plibNorm(x)!==_plibNorm(o.v[0])):fab&&_plib.fab2&&!_plibPicked(f,o.v,v[f])?[...v[f],o.v[0]]:o.v);
  if(fab){_plib.fq='';_plib.fab2=false;}
  if(fill)return _plibFillNext();
  _plibFresh();
}
Object.assign(_PLIB_DO,{
  pick:_plibPick,
  vend(x,it){const [k,...n]=x.split('|'),w=Object.assign({},_plibView(it).work,{[k]:{vendor:n.join('|')}});_plibSet(it,'work',w);_plibFresh();},
  nofab(x,it){_plibSet(it,'fabricTypes',_plibView(it).fabricTypes.filter(y=>y!==x));},
  fab2(){_plib.fab2=!_plib.fab2;},
  cg(g,it){_plib.cg={id:it.id,g};},
  kind(x){_plibEdit({dataset:{e:'kind'},value:x,closest:()=>null});},
  groups(){_plib.gl=!_plib.gl;},
  fback(){_plibFillTo(_plib.q.i-1);},
  fskip(){_plibFillTo(_plib.q.i+1);},
  fnext:_plibFillNext,
  fagain(){[..._plibFS.bad].forEach(([id,x])=>_plibFillPut(id,x.k));},
  many(k){_plib.bk=null;_PLIB_DO.bulk();if(k==='tags')_plib.bk.do='add';location.hash=_plibLink({q:'',show:'use',t:{[k==='tags'?'color':'season']:['-']}});}
});
document.addEventListener('keydown',e=>{   // the keys of "Fill one by one"
  if(currentPage!=='library'||_plib.r.tab!=='fill'||!_plib.q||e.ctrlKey||e.metaKey||e.altKey||e.repeat||document.getElementById('po-dlg'))return;
  const t=e.target,typing=/^(INPUT|SELECT)$/.test(t.tagName)&&t.type!=='checkbox',go=(f,...a)=>{e.preventDefault();f(...a);};
  if(e.key==='Enter'){
    if(/^(BUTTON|A)$/.test(t.tagName)||t.type==='file')return;   // the button itself is pressed
    if(t.id==='plib-fq'&&_plib.fq.trim())return go(_plibPick,'fabricTypes|0');
    if(typing&&_plib.r.a[0]!=='colour')return;                    // Enter in a table or a vendor box does not leave the product
    return go(_plibFillNext);
  }
  if(typing)return;
  if(e.key==='ArrowRight')go(_plibFillNext);else if(e.key==='ArrowLeft'){if(_plib.q.i)go(_PLIB_DO.fback);}else if(e.key.toLowerCase()==='s')go(_PLIB_DO.fskip);
  else if(/^[1-9]$/.test(e.key)){const b=document.getElementById('plib-o-'+(e.key-1));if(b)go(_plibPick,b.dataset.v);}
});

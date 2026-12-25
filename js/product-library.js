/* product-library.js: the Product Library (part 1, look only). One place that shows every product, read by the other sections later.
   It joins, by article code: articles (the base), the daily Shopify copy (shopify_articles), the saved season (inventory_article_meta),
   the trims (trim_templates), today's stock count, the sales totals, and the POs the app already holds. It writes NOTHING.
   Links: #library, #library/web[/Category[/Sub-category]], #library/missing[/what], #library/p/CODE[/SIZE].
   Few reads: the last copy is kept on the device (js/si-cache.js, cleared at sign-out); see _plibLoad and docs/claude/product-library.md. */
const _PLIB_USERS=['afnan','ammar','mustafa'];
const _PLIB_FULL_MS=12*3600000,_PLIB_CHECK_MS=5*60000,_PLIB_OVERLAP_MS=10*60000,_PLIB_PAGE=48;
const _PLIB_OLD='Not made here';   // jeans, jorts and waist sizes: old stock that is still on Shopify
// Code letters > category, sub-category; the last column finds the same row from a Shopify product type (for products with no code).
const _PLIB_KINDS=[
  ['GP CP AP','Tops','Graphic tees',/graphic|anime|raglan/],['GB CB','Tops','Plain tees',/basic|henley/],['GBT','Tops','Baby tees',/baby/],
  ['GS CS','Tops','Shirts',/shirt/],['GJ CJ AJ','Tops','Jerseys',/jersey/],['GTT ATT','Tops','Tank tops',/sando|tank/],
  ['GHZ','Winter tops','Zipper hoodies',/zipper|utility/],['GH CH AH','Winter tops','Hoodies',/hoodie/],['GSH','Winter tops','Sweatshirts',/sweatshirt/],
  ['GO','Winter tops','Jackets',/jacket/],['GSW','Winter tops','Knitwear',/knit/],
  ['GST AST','Bottoms','Trousers',/trouser|sweatpant|live in/],['GSO ASO','Bottoms','Shorts',/shorts/],['GC CC','Bottoms','Cargos',/cargo/],
  ['GCO','Sets','Co-ord sets',/co-?ord/],['GHW','Headwear','Caps',/cap\b|headwear/],
  ['GD CD AD',_PLIB_OLD,'Jeans',/denim|jean/],['GJO',_PLIB_OLD,'Jorts',/jort/]];
const _PLIB_CHECKS=[['pic','Picture'],['code','Code'],['fab','Fabric type'],['chart','Size chart'],['trims','Trims'],['bars','Barcodes'],['vendor','Vendor']];
const _PLIB_SEASONS=[['winter','Winter'],['summer','Summer'],['all','All season'],['','No season']];
const _PLIB_SHOW=[['use','In use'],['miss','Missing details'],['shop','Only on Shopify'],['app','Not on Shopify'],['nocode','No code yet'],['two','Code used for two products'],['old','Retired'],['every','Everything']];
const _PLIB_SIZES=['XXXS','XXS','XS','S','M','L','XL','2XL','3XL','4XL'];
const _PLIB_PARTS={art:'products',shop:'the Shopify copy',season:'seasons',trims:'trims',stock:'Shopify pieces',sold:'sales'};

let _plib={r:{tab:'products',a:[]},f:{q:'',group:'',kind:'',season:'*',show:'use'},n:_PLIB_PAGE,y:{},from:'dashboard'};   // what is on screen
let _plibD=null;             // the data: {art,shop,noCode,season,trims,stock,sold} plus P[part]={full,at,err}
let _plibRun=null,_plibRan=0,_plibM=null,_plibMKey=[];

/* ── small helpers ── */
function plibCanSee(){return typeof session!=='undefined'&&!!session&&_PLIB_USERS.includes(session.u);}
const _plibEsc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const _plibNum=n=>n==null?'Not known':Number(n).toLocaleString('en-US');
const _plibWords=(n,w)=>_plibNum(n)+' '+w+(n===1?'':'s');
const _plibDay=ms=>new Date(ms+5*3600000).toISOString().slice(0,10);   // the Pakistan day
const _plibWhen=ms=>ms?new Date(ms).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true}):'';
const _plibHref=(...a)=>'#library/'+a.map(encodeURIComponent).join('/');
const _plibSize=s=>({XXL:'2XL',XXXL:'3XL',ONE:'One size'})[s]||s;
const _plibOrder=s=>{const i=_PLIB_SIZES.indexOf(s);return i<0?100+(parseInt(s,10)||0):i;};
const _plibCode=sku=>/^([A-Z]{2,3}\d{3,}(?:-[TB])?)(?:-([A-Z0-9]+))?$/.exec(String(sku||'').trim().toUpperCase());   // the same rule as shopify-catalog-sync.js
// Are two names the same product? Garment words are ignored and more than half of the shorter name must match, so "Aim Shorts Heather Grey" is not "Aim Shorts Arctyc White".
const _PLIB_PLAIN=new Set('the tee tees t shirt shirts tshirt top tops hoodie hoodies jersey jerseys sando babytee baby trouser trousers pants pant cargo cargos zipper sweatshirt short shorts denim jorts cap jacket polo raglan full sleeve sleeves washed wash basic essential core basketball anime winter winters v1 v2 and of a in'.split(' '));
const _PLIB_COLOURS=/^(black|white|grey|gray|blue|green|red|brown|beige|cream|pink|maroon|olive|navy|mocha|purple|yellow|orange|khaki|light|dark)$/;
function _plibSame(a,b){
  const w=s=>{const all=String(s||'').toLowerCase().replace(/grvy/g,'groovy').match(/[a-z0-9]+/g)||[],k=all.filter(x=>!_PLIB_PLAIN.has(x));return[...new Set(k.length?k:all)];};
  const A=w(a),B=w(b);if(!A.length||!B.length)return false;
  if(A.join('')===B.join(''))return true;
  const both=A.filter(x=>B.includes(x));
  if(both.every(x=>_PLIB_COLOURS.test(x)))return false;   // only a colour in common says nothing
  return both.length/Math.min(A.length,B.length)>0.5;
}
function _plibImg(u,w){
  u=String(u||'');
  if(!/^https:\/\/[^\s"'<>\\]+$/.test(u))return'';
  return/^https:\/\/cdn\.shopify\.com\//.test(u)?u+(u.includes('?')?'&':'?')+'width='+w:u;
}

/* ── reading. Each part stands alone: one that fails keeps its old copy, says so, and is read again on the next check ── */
// Server answers only: with no connection the Firestore cache can answer with a few old documents, which must not look like the whole list.
async function _plibDocs(q){const s=await getDocs(q);if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');return s.docs.map(d=>({id:d.id,...d.data()}));}
async function _plibDoc(col,id){const s=await getDoc(doc(db,col,id));if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');return s.exists()?s.data():null;}
// Only what changed since the last read (every writer of these two collections sets updatedAt), or everything when `full`.
async function _plibChanged(col,old,full,since,pick){
  const rows=await _plibDocs(full?collection(db,col):query(collection(db,col),where('updatedAt','>',since)));
  const out=full?{}:Object.assign({},old);rows.forEach(r=>{out[r.id]=pick(r);});return out;
}
const _PLIB_READ={
  async art(D,full,at){D.art=await _plibChanged('articles',D.art,full,new Date(at-_PLIB_OVERLAP_MS).toISOString(),r=>r);},
  async season(D,full,at,force){
    if(!force&&typeof _siMetaState!=='undefined'&&_siMetaState==='ok'){D.season={};_siMeta.forEach((m,c)=>{D.season[c]=m.season||'';});return;}   // Inventory Intel already holds it
    D.season=await _plibChanged('inventory_article_meta',D.season,full,at-_PLIB_OVERLAP_MS,r=>r.season||'');
  },
  async shop(D,full){   // the copy is made once a day: read it again only when its stamp has moved
    const m=await _plibDoc('shopify_sync_meta','articles_rollup'),t=m&&m.last_success_at,ms=t&&t.toMillis?t.toMillis():0;
    if(D.shop&&(ms?ms===D.shopAt:!full))return;
    const rows=await _plibDocs(collection(db,'shopify_articles')),shop={};
    rows.forEach(r=>{shop[r.id]={status:r.status||'',waist:r.size_axis==='waist',img:r.image_url||'',titles:r.product_titles||[],sizes:r.sizes_seen||[],v:r.variants||null};});
    D.shop=shop;D.shopAt=ms;D.noCode=(m&&m.unkeyed_products)||[];
  },
  async trims(D,full,at,force){   // templates carry no reliable change time, so they are read whole, at most every 12 hours
    const held=!force&&typeof allTemplates!=='undefined'&&allTemplates.length&&!_storeLoadErrors.trim_templates?allTemplates:null;
    if(!held&&!full)return;
    const rows=held||await _plibDocs(collection(db,'trim_templates')),trims={};rows.forEach(t=>{if(t.productCode)trims[t.productCode]={name:t.productName||'',items:t.items||[]};});
    D.trims=trims;
  },
  async stock(D,full){   // one document holds the pieces of every variant (shopify-inventory-snapshot.js, twice a day)
    const now=Date.now(),today=_plibDay(now),prev=_plibDay(now-86400000);
    if(!full&&D.stock.day===today)return;
    let day=today,s=await _plibDoc('shopify_inventory_snapshots',today);
    if(!s){if(!full&&D.stock.day===prev)return;day=prev;s=await _plibDoc('shopify_inventory_snapshots',prev);}
    if(!s)throw new Error('no count for today or yesterday');
    const by={},rest={};
    Object.values(s.items||{}).forEach(x=>{
      const n=Number(x.available)||0,m=_plibCode(x.sku);
      if(!m){rest[x.variant_id]=(rest[x.variant_id]||0)+n;return;}
      const z=by[m[1]]=by[m[1]]||{},k=_plibSize(m[2]||'ONE');z[k]=(z[k]||0)+n;
    });
    D.stock={day,by,rest};
  },
  async sold(D,full){
    if(!full)return;
    const s=await _plibDoc('shopify_article_summary','all');D.sold=s?{}:null;((s&&s.articles)||[]).forEach(a=>{D.sold[a.code]={n:a.u28,colour:a.c||''};});
  }
};
// force: '' = what is due, 'all' = the Refresh button, 'failed' = Try again reads only the parts that failed.
function _plibLoad(force){
  if(_plibRun)return _plibRun;
  if(!force&&Date.now()-_plibRan<_PLIB_CHECK_MS)return Promise.resolve();
  _plibRan=Date.now();
  _plibRun=(async()=>{
    if(!_plibD){const c=window.siCache?await window.siCache.get('plib1'):null;_plibD=(c&&c.value)||{P:{}};_plibPaint();}
    const D=_plibD;
    await Promise.all(Object.keys(_PLIB_READ).map(async k=>{
      const p=D.P[k]=D.P[k]||{full:0,at:0},t=Date.now(),full=!!force||!D[k]||t-p.full>_PLIB_FULL_MS;
      if(force==='failed'&&!p.err)return;
      try{await _PLIB_READ[k](D,full,p.at,force);p.at=t;if(full)p.full=t;p.err='';}
      catch(e){p.err=(e&&(e.code||e.message))||'failed';console.warn('[library] '+k+':',p.err);}
      _plibM=null;_plibPaint();
    }));
    if(window.siCache&&!window.__gvSignOutStarted)window.siCache.put('plib1',D);
  })().finally(()=>{_plibRun=null;_plibPaint();});
  _plibPaint();
  return _plibRun;
}

/* ── the list: one row per code, worked out once per change ── */
const _plibPOs=()=>typeof allPOs!=='undefined'?allPOs:[];
const _plibPosOk=()=>typeof _posLoadAt!=='undefined'&&_posLoadAt!==null&&!(_posLoadFailed||[]).includes('pos');
function _plibKind(code,type,waist){
  const p=(/^[A-Z]+/.exec(code||'')||[''])[0],r=_PLIB_KINDS.find(k=>p?k[0].split(' ').includes(p):k[3].test(String(type).toLowerCase()))||['','Other','Not sorted yet'];
  return[waist?_PLIB_OLD:r[1],r[2]];
}
// Fabric type and extra work, from the newest PO whose saved name is this product. Another name under the code is never used.
function _plibFromPO(pos,names){
  const po=pos.find(p=>names.length&&names.every(n=>_plibSame(p.name,n)));
  if(!po)return{other:pos.length?pos[0]:null};
  const j=po.jobCopies,e=!!(po.embellishment&&po.embellishment.required),work=[];
  if(j){if(j.printing)work.push('Printing');if(j.embroidery)work.push('Embroidery');}
  if(e&&!work.length)work.push('Printing or embroidery');
  if(j&&j.washing)work.push('Washing or garment dye');
  return{id:po.id||po.fbKey,fab:String(po.fabric||'').trim(),work:j||po.embellishment?work:null};
}
function _plibModel(){
  const D=_plibD||{P:{}},pos=_plibPOs(),key=[pos,pos.length,_plibPosOk(),typeof allCustomProducts!=='undefined'?allCustomProducts:0];
  if(_plibM&&key.every((k,i)=>k===_plibMKey[i]))return _plibM;
  const art=D.art||{},shop=D.shop||{},items=[],bars={},byCode={},newList={};
  if(typeof getProductCatalog==='function')getProductCatalog().forEach(p=>{newList[String(p.code).toUpperCase()]=p.name;});
  [...pos].sort((a,b)=>(b.ts||0)-(a.ts||0)).forEach(p=>{const c=String(p.code||'').trim().toUpperCase();if(c&&p.poStatus!=='cancelled')(byCode[c]=byCode[c]||[]).push(p);});
  const add=(id,code,a,s,type,free)=>{
    const titles=s?s.titles:[],mine=a&&a.name||'',name=mine&&(!titles.length||titles.some(t=>_plibSame(t,mine)))?mine:titles[0]||mine||code;
    const title=titles.find(t=>_plibSame(t,name))||titles[0],real=[mine,title].filter(Boolean);   // what this product is called today
    const names=[['Product list',mine],...[title,...titles.filter(t=>!_plibSame(t,name)&&t!==title)].map(t=>['Shopify',t]),['New PO list',newList[code]]].filter(n=>n[1]);
    const [g,k]=_plibKind(code,type,s&&s.waist),stock=!D.stock?null:free?(free.some(v=>v in D.stock.rest)?free.reduce((o,v)=>o+(D.stock.rest[v]||0),0):null):D.stock.by[code]||null;
    const it={id,code,name,two:code&&names.some(n=>!_plibSame(n[1],name))?names:null,a,s,group:a&&a.group||g,kind:a&&a.kind||k,season:D.season?D.season[code]||'':null,
      ret:!!a&&a.active===false,img:s&&s.img||'',sold:D.sold&&D.sold[code]?D.sold[code].n:null,colour:D.sold&&D.sold[code]?D.sold[code].colour:'',pos:byCode[code]||[]};
    it.po=code?_plibFromPO(it.pos,real):{};
    it.fab=a&&a.fabricTypes&&a.fabricTypes.length?a.fabricTypes.join(', '):'';
    it.stock=stock&&typeof stock==='object'?stock:null;
    it.pieces=it.stock?Object.values(it.stock).reduce((x,y)=>x+y,0):typeof stock==='number'?stock:null;
    const v={};Object.entries(s&&s.v||{}).forEach(([z,x])=>{(v[_plibSize(z)]=v[_plibSize(z)]||[]).push(x,...x.also||[]);});
    it.sizes=[...new Set([...Object.keys(v),...(s?s.sizes:[]).map(_plibSize),...Object.keys(it.stock||{})])].sort((x,y)=>_plibOrder(x)-_plibOrder(y));
    it.v=v;
    Object.entries(v).forEach(([z,l])=>l.forEach(x=>{if(x.barcode)(bars[x.barcode.toUpperCase()]=bars[x.barcode.toUpperCase()]||[]).push({it,z});}));
    const t=D.trims&&D.trims[code];
    it.trims=t&&t.items.length?t:null;it.trimsOther=!!it.trims&&!!t.name&&!real.some(n=>_plibSame(n,t.name));
    items.push(it);
  };
  [...new Set([...Object.keys(art),...Object.keys(shop)])].sort().forEach(c=>add(c,c,art[c],shop[c]));
  (D.noCode||[]).forEach(p=>add('shopify-'+p.product_id,'',null,{titles:[p.title],status:p.status,img:p.image_url,sizes:[],v:null},p.product_type,p.variant_ids||[]));
  items.forEach(it=>{   // true, false, or null when it cannot be known now
    const {a,s,po}=it;
    it.ok={pic:it.img?true:D.shop?false:null,code:!!it.code,fab:D.art?!!it.fab:null,chart:D.art?!!(a&&a.sizeChart):null,
      trims:D.trims?!!it.trims&&!it.trimsOther:null,vendor:po.work?!po.work.length:null,
      bars:!D.shop||(s&&!s.v)?null:!!s&&it.sizes.length>0&&it.sizes.every(z=>_plibBar(it,z,bars).ok)};
    it.miss=it.ret||it.group===_PLIB_OLD?[]:_PLIB_CHECKS.filter(c=>it.ok[c[0]]===false).map(c=>c[0]);
    it.text=[it.name,...(it.two||[]).map(n=>n[1]),it.code,it.colour,it.fab||po.fab,...Object.values(it.v).flat().map(x=>x.barcode)].join(' ').toLowerCase();
  });
  const known=items.reduce((n,i)=>n+(i.pieces||0),0),total=D.stock?[D.stock.rest,...Object.values(D.stock.by)].reduce((n,o)=>n+Object.values(o).reduce((x,y)=>x+y,0),0):null;
  _plibMKey=key;
  return _plibM={items,bars,by:new Map(items.map(i=>[i.id,i])),total,loose:total===null?null:total-known};
}
function _plibBar(it,z,bars){
  const l=it.v[z]||[],b=l.map(x=>x.barcode).filter(Boolean);
  if(it.s&&!it.s.v)return{ok:false,text:'Not known yet'};
  if(!b.length)return{ok:false,text:'Missing'};
  const twice=b.find(x=>bars[x.toUpperCase()].length>1),where=twice?bars[twice.toUpperCase()].filter(x=>x.it!==it||x.z!==z).map(x=>(x.it===it?'':x.it.code+' ')+x.z):[];
  return{ok:!twice,code:b.join(', '),text:twice?'Used twice'+(where.length?', also '+[...new Set(where)].join(', '):''):'From Shopify'};
}
function _plibFind(M){
  const f=_plib.f,q=f.q.trim().toLowerCase();
  const show={use:i=>!i.ret,miss:i=>i.miss.length,shop:i=>!i.a&&i.code,app:i=>!i.s,nocode:i=>!i.code,two:i=>i.two,old:i=>i.ret,every:()=>true}[f.show];
  const L=M.items.filter(i=>(q?i.text.includes(q):true)&&show(i)&&(!f.group||i.group===f.group)&&(!f.kind||i.kind===f.kind)&&(f.season==='*'||i.season===f.season));
  return _plibBest(L);
}
const _plibBest=L=>L.sort((a,b)=>(b.sold||0)-(a.sold||0)||(a.code<b.code?-1:1));

/* ── the page ── */
const _plibTag=(t,c)=>`<span class="plib-tag ${c||''}">${_plibEsc(t)}</span>`;
const _plibPic=(it,w)=>`<span class="plib-pic"><i>${it.code?_plibEsc(it.code):'No code'}</i>${_plibImg(it.img,w)?`<img src="${_plibEsc(_plibImg(it.img,w))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`:''}</span>`;
const _plibSea=it=>it.season===null?'Season not loaded':(_PLIB_SEASONS.find(s=>s[0]===it.season)||['','No season'])[1];
const _plibLabel=id=>(_PLIB_CHECKS.find(c=>c[0]===id)||['',''])[1];
function _plibState(it){
  if(it.ret)return _plibTag('Retired');
  if(it.group===_PLIB_OLD)return _plibTag('Old stock');
  const n=_PLIB_CHECKS.filter(c=>it.ok[c[0]]===true).length;
  return it.miss.length?`<span class="plib-done" title="Missing: ${it.miss.map(_plibLabel).join(', ')}"><i><b style="width:${100*n/7}%"></b></i>${n} of 7 filled</span>`:_PLIB_CHECKS.some(c=>it.ok[c[0]]===null)?_plibTag('Nothing missing so far'):_plibTag('Complete','ok');
}
function _plibCard(it,mark){
  const where=!it.code?'':!it.s&&_plibD.shop?_plibTag('Not on Shopify'):!it.a&&_plibD.art?_plibTag('Only on Shopify','warn'):it.s&&it.s.status!=='active'?_plibTag('Shopify: '+it.s.status):'';
  return`<li><a class="plib-card" href="${_plibHref('p',it.id,...mark||[])}">${_plibPic(it,400)}<span class="plib-in"><b class="plib-nm">${_plibEsc(it.name)}</b><span class="plib-cd">${it.code?_plibEsc(it.code):'No code yet'}</span>
    <span class="plib-mute">${it.sizes.length?_plibEsc(it.sizes.join(' ')):'No sizes'}</span><span class="plib-line"><span><b>${_plibNum(it.pieces)}</b>${it.pieces===null?'':' in Shopify'}</span><span class="plib-mute">${_plibSea(it)}</span></span>
    <span class="plib-tags">${_plibState(it)}${where}${it.two?_plibTag('Two names','warn'):''}</span></span></a></li>`;
}
function _plibCards(L){
  return`<ol class="plib-grid">${L.slice(0,_plib.n).map(i=>_plibCard(i)).join('')}</ol>${L.length>_plib.n?`<p class="plib-more"><button data-k="more">Show ${Math.min(_PLIB_PAGE,L.length-_plib.n)} more</button><span class="plib-mute">${_plib.n} of ${_plibNum(L.length)}</span></p>`:''}`;
}
const _plibSelect=(k,label,o)=>`<select id="plib-f-${k}" data-f="${k}" aria-label="${label}">${o.map(([v,t])=>`<option value="${_plibEsc(v)}"${_plib.f[k]===v?' selected':''}>${_plibEsc(t)}</option>`).join('')}</select>`;
const _plibKinds=(M,g)=>[...new Set(M.items.filter(i=>i.group===g).map(i=>i.kind))].sort();
function _plibGroups(M){const o=[...new Set(_PLIB_KINDS.map(k=>k[1])),'Other'];return[...new Set(M.items.map(i=>i.group))].sort((a,b)=>o.indexOf(a)-o.indexOf(b));}
function _plibProducts(M){
  const f=_plib.f,L=_plibFind(M),hit=M.bars[f.q.trim().toUpperCase()];
  return`<div class="plib-bar">${_plibSelect('show','Show',_PLIB_SHOW)}${_plibSelect('group','Category',[['','All categories'],..._plibGroups(M).map(g=>[g,g])])}${f.group?_plibSelect('kind','Sub-category',[['','All of '+f.group],..._plibKinds(M,f.group).map(k=>[k,k])]):''}${_plibSelect('season','Season',[['*','All seasons'],..._PLIB_SEASONS])}
    <span class="plib-mute" role="status">${_plibWords(L.length,'product')}${_plibD.sold?', best sellers first':''}</span></div>
    ${hit&&hit.length>1?`<p class="plib-note warn">This barcode is on ${hit.length} sizes: ${hit.map(h=>_plibEsc(h.it.code+' '+h.z)).join(', ')}. Open the right one below.</p>`:''}
    ${L.length?_plibCards(L):`<p class="plib-empty">No product matches.${f.q||f.group||f.show!=='use'||f.season!=='*'?' <button data-k="clear">Clear search and filters</button>':''}</p>`}`;
}
const _plibBox=(t,b,c)=>`<section class="plib-box ${c||''}"><h2>${t}</h2>${b}</section>`;
function _plibProduct(M,id,size){
  const it=M.by.get(id);
  if(!it)return`<p class="plib-empty">${!_plibD.art||!_plibD.shop?'This product is not in what has loaded so far.':'There is no product with the code '+_plibEsc(id)+'.'} <a href="#library">See all products</a></p>`;
  const {s,po}=it,main=z=>(it.v[z]||[])[0]||{},prices=[...new Set(Object.values(it.v).flat().map(x=>x.price).filter(Boolean))].sort((a,b)=>a-b);
  const from=x=>`<span class="plib-from">From ${_plibEsc(po.id)}, not approved yet</span>`,none=po.other?`<span class="plib-mute">Not known. The last PO under this code is for "${_plibEsc(po.other.name)}", so nothing is taken from it.</span>`:_plibPosOk()?'<span class="plib-mute">Not known. No PO for it yet.</span>':'<span class="plib-mute">POs have not loaded.</span>';
  const open=it.pos.filter(p=>porStageOf(p)!=='completed'),names=[it.name,...(it.two||[]).map(n=>n[1])],D=_plibD;
  const dl=r=>`<dl class="plib-dl">${r.map(([a,b])=>`<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`;
  const sizes=it.sizes.length?`<div class="plib-tw"><table class="plib-t"><thead><tr><th>Size</th><th class="n">Pieces</th><th>Barcode</th><th>Status</th></tr></thead><tbody>${it.sizes.map(z=>{const b=_plibBar(it,z,M.bars),m=main(z);return`<tr${z===size?' class="on" aria-current="true"':''}><th scope="row">${_plibEsc(z)}</th><td class="n">${_plibNum(it.stock?it.stock[z]||0:null)}</td><td class="plib-mono">${_plibEsc(b.code||'')}</td><td>${_plibTag(b.text,b.ok?'ok':b.text==='Not known yet'?'':'warn')}${m.also?' '+_plibTag((m.also.length+1)+' items on this size','warn'):''}</td></tr>`;}).join('')}</tbody></table></div>`:'<p class="plib-mute">No sizes known. It has no sizes on Shopify under this code.</p>';
  const trims=it.trims?`${it.trimsOther?`<p class="plib-note warn">These trims were saved for "${_plibEsc(it.trims.name)}".</p>`:''}<ul class="plib-ul">${it.trims.items.map(t=>`<li><span>${_plibEsc(t.itemName||t.itemCode)}</span><b>${_plibEsc(t.qtyPerPiece)} a piece</b></li>`).join('')}</ul>`:`<p class="plib-mute">${D.trims?'No trims saved for this product.':'Trims have not loaded.'}</p>`;
  return`<article class="plib-page"><div class="plib-side">${_plibPic(it,900)}${_plibBox('Details',`<ul class="plib-ul plib-chk">${_PLIB_CHECKS.map(([k,l])=>`<li class="${it.ok[k]===true?'y':it.ok[k]===false?'x':''}"><span>${l}</span><b>${it.ok[k]===true?(k==='vendor'?'Not needed':'Saved'):it.ok[k]===false?(k==='fab'&&po.fab?'Not approved':k==='bars'&&it.sizes.length&&it.sizes.every(z=>_plibBar(it,z,M.bars).code)?'Used twice':'Missing'):'Not known'}</b></li>`).join('')}</ul>`)}</div>
    <div class="plib-main"><header><h2>${_plibEsc(it.name)}</h2><p><span class="plib-cd">${it.code?_plibEsc(it.code):'No code yet'}</span>${_plibState(it)}${s?_plibTag(s.status==='active'?'On Shopify':'Shopify: '+s.status):_plibTag(D.shop?'Not on Shopify':'Shopify not loaded')}${!it.a&&it.code&&D.art?_plibTag('Only on Shopify','warn'):''}</p></header>
    ${it.two?`<div class="plib-note warn"><b>Code used for two products</b><p>${it.two.map(n=>`${n[0]}: "${_plibEsc(n[1])}"`).join('. ')}.</p><p>If it is one product with a new name, nothing is wrong. If not, one of them needs its own code.</p></div>`:''}
    <div class="plib-cols"><div>${_plibBox('Product',dl([['Category',`<a href="${_plibHref('web',it.group,it.kind)}">${_plibEsc(it.group)}, ${_plibEsc(it.kind)}</a>`],['Season',_plibSea(it)],['Colour',_plibEsc(it.colour||'Not known')],['Price',prices.length?'Rs '+prices.map(_plibNum).join(' to '):'Not known'],['Pieces in Shopify',_plibNum(it.pieces)],['Sold in 28 days',_plibNum(it.sold)]]))}
      ${_plibBox('Making',dl([['Fabric type',it.fab?_plibEsc(it.fab):po.fab?_plibEsc(po.fab)+from():none],['Extra work',po.work?(po.work.length?_plibEsc(po.work.join(', ')):'None')+from():po.id?'<span class="plib-mute">Not written on '+_plibEsc(po.id)+'</span>':none]]))}${_plibBox('Trims for one piece',trims)}</div>
    <div>${_plibBox('Sizes and barcodes',sizes)}${_plibBox('Open POs',open.length?`<ul class="plib-ul">${open.map(p=>`<li><a href="#po=${encodeURIComponent(p.id||p.fbKey)}">${_plibEsc(p.id||p.fbKey)}</a><span>${_plibEsc(porStageLabel(porStageOf(p)))}${names.some(n=>_plibSame(n,p.name))&&!it.two?'':`, "${_plibEsc(p.name)}"`}</span><b>${_plibWords(phPoUnits(p).units||0,'piece')}</b></li>`).join('')}</ul>`:`<p class="plib-mute">${_plibPosOk()?'No PO is open for it.':'POs have not loaded.'}</p>`)}</div></div></div></article>`;
}
// Category > sub-category. Retired products are one group of their own, so every product and every piece is counted once.
function _plibWeb(M,g,k){
  const D=_plibD,grp=i=>i.ret?'Retired':i.group,sum=L=>L.some(i=>i.pieces!==null)?L.reduce((n,i)=>n+(i.pieces||0),0):null;
  const all=L=>[_plibNum(L.length),_plibNum(sum(L)),..._PLIB_SEASONS.map(s=>D.season?_plibNum(L.filter(i=>i.season===s[0]).length):'-')];
  if(g){
    const L=_plibBest(M.items.filter(i=>grp(i)===g&&(!k||i.kind===k)));
    return`<nav class="plib-crumb" aria-label="Where you are"><a href="#library/web">All categories</a><span>/</span>${k?`<a href="${_plibHref('web',g)}">${_plibEsc(g)}</a><span>/</span><b>${_plibEsc(k)}</b>`:`<b>${_plibEsc(g)}</b>`}<span class="plib-mute">${_plibWords(L.length,'product')}, ${sum(L)===null?'pieces not known':_plibWords(sum(L),'piece')+' in Shopify'}</span></nav>${_plibCards(L)}`;
  }
  const head='<div class="plib-wr plib-wh"><span></span><span>Products</span><span>Pieces</span>'+_PLIB_SEASONS.map(s=>`<span>${s[1]}</span>`).join('')+'</div>',cells=a=>a.map((x,i)=>`<span data-h="${['','',..._PLIB_SEASONS.map(s=>s[1])][i]}">${x}</span>`).join('');
  const row=(L,name,href)=>`<a class="plib-wr" href="${href}"><span>${_plibEsc(name)}</span>${cells(all(L))}</a>`;
  const groups=[..._plibGroups(M).filter(x=>M.items.some(i=>grp(i)===x)),...M.items.some(i=>i.ret)?['Retired']:[]];
  return`<div class="plib-sum">${[['Products',_plibNum(M.items.length)],['Pieces in Shopify',_plibNum(M.total)],..._PLIB_SEASONS.map((s,n)=>[s[1],all(M.items)[n+2]])].map(([a,b])=>`<div><b>${b}</b><span>${a}</span></div>`).join('')}</div>
    <p class="plib-mute plib-say">Pieces are what Shopify can sell${D.stock?', counted on '+new Date(D.stock.day).toLocaleDateString('en-GB',{day:'numeric',month:'long',timeZone:'UTC'}):''}. They include pieces put up early for overselling, so this is not shelf stock.</p>
    <div class="plib-web">${groups.map(x=>{const L=M.items.filter(i=>grp(i)===x);return`<section class="plib-box"><h2><a href="${_plibHref('web',x)}">${_plibEsc(x)}</a></h2>${x===_PLIB_OLD?'<p class="plib-mute">Jeans, jorts and waist sizes. Old stock that is still on Shopify.</p>':''}${head}${[...new Set(L.map(i=>i.kind))].sort().map(z=>row(L.filter(i=>i.kind===z),z,_plibHref('web',x,z))).join('')}<div class="plib-wr plib-wt"><span>Total</span>${cells(all(L))}</div></section>`;}).join('')}
    ${M.loose?`<section class="plib-box"><h2>Not matched to a product</h2><p class="plib-mute">Shopify counts ${_plibWords(M.loose,'piece')} on items whose code is not in this list. They are in the total above.</p></section>`:''}</div>`;
}
function _plibMissing(M,k){
  const L=M.items.filter(i=>i.miss.length&&(!k||i.miss.includes(k))),fromPO=M.items.filter(i=>i.miss.includes('fab')&&i.po.fab).length;
  return`<nav class="plib-tiles" aria-label="What is missing">${_PLIB_CHECKS.map(([c,l])=>{const n=M.items.filter(i=>i.miss.includes(c)).length,unknown=M.items.length>0&&M.items.every(i=>i.ok[c]===null);return`<a href="${_plibHref('missing',...c===k?[]:[c])}"${c===k?' aria-current="true"':''}><b>${unknown?'Not known':_plibNum(n)}</b><span>${l}</span></a>`;}).join('')}</nav>
    <p class="plib-mute plib-say">${_plibWords(L.length,'product')} ${k?'with no '+_plibLabel(k).toLowerCase():'with something missing'}${_plibD.sold?', best sellers first':''}. Retired products and old jeans are left out.${(!k||k==='fab')&&fromPO?` ${_plibWords(fromPO,'fabric type')} can come from the last PO once one of you approves it.`:''}</p>${L.length?_plibCards(_plibBest(L)):''}`;
}

/* ── painting: only what changed on the page is replaced, so the search box, the focus and the scroll stay ── */
function _plibPut(id,html){
  const el=document.getElementById(id);if(!el||el._h===html)return;
  const f=document.activeElement,keep=f&&f.id&&el.contains(f)?f.id:'';
  el.innerHTML=html;el._h=html;
  if(keep){const n=document.getElementById(keep);if(n)n.focus({preventScroll:true});}
}
function _plibStatus(){
  const D=_plibD||{P:{}},bad=Object.keys(_PLIB_PARTS).filter(k=>D.P[k]&&D.P[k].err),at=Math.max(0,...Object.values(D.P).map(p=>p.at||0));
  _plibPut('plib-st',`<button id="plib-re" data-k="refresh" aria-busy="${!!_plibRun}">${_plibRun?'Checking':'Refresh'}</button><span class="plib-mute">${at?'Checked '+_plibWhen(at):''}${D.shopAt?'. Shopify copy '+_plibWhen(D.shopAt):''}</span>`);
  _plibPut('plib-err',bad.length?`<p class="plib-note bad" role="alert"><b>Could not load ${bad.map(k=>_PLIB_PARTS[k]).join(', ')}.</b> ${bad.some(k=>D[k])?'The last saved copy is shown where there is one.':'Those details say "Not known" below.'} <button data-k="retry">Try again</button></p>`:'');
}
function _plibPaint(){
  if(currentPage!=='library'||!document.getElementById('plib'))return;
  const {tab,a}=_plib.r,D=_plibD;
  _plibStatus();
  _plibPut('plib-tabs',[['products','Products','#library'],['web','Web of products','#library/web'],['missing','Missing details','#library/missing']].map(([k,l,h])=>`<a href="${h}"${k===tab?' aria-current="page"':''}>${l}</a>`).join(''));
  if(!D||(!D.art&&!D.shop)){_plibPut('plib-body',_plibRun||!D?gvSkeleton(6):'<p class="plib-empty">No products could be loaded.</p>');return;}
  const M=_plibModel();
  _plibPut('plib-body',tab==='p'?_plibProduct(M,...a):tab==='web'?_plibWeb(M,...a):tab==='missing'?_plibMissing(M,...a):_plibProducts(M));
}
function plibRenderPage(m){
  if(!plibCanSee()){m.innerHTML='<div class="empty">The Product Library is for Afnan, Ammar and Mustafa for now.</div>';return;}
  if(!document.getElementById('plib')){
    m.innerHTML=`<div id="plib"><header class="plib-head"><h1>Product Library</h1><input type="search" id="plib-q" placeholder="Name, code, colour, fabric or barcode" aria-label="Search products" autocomplete="off"><div id="plib-st"></div><nav id="plib-tabs" aria-label="Product Library"></nav></header><div id="plib-err"></div><div id="plib-body"></div></div>`;
    const el=document.getElementById('plib'),q=document.getElementById('plib-q');
    q.value=_plib.f.q;
    q.addEventListener('input',()=>{_plib.f.q=q.value;_plib.n=_PLIB_PAGE;if(_plib.r.tab==='products')_plibPaint();else{delete _plib.y['#library'];location.hash='#library';}});
    q.addEventListener('keydown',e=>{if(e.key==='Enter')_plibEnter(q);});
    el.addEventListener('click',_plibClick);
    el.addEventListener('change',e=>{const k=e.target.dataset.f;if(!k)return;_plib.f[k]=e.target.value;if(k==='group')_plib.f.kind='';_plib.n=_PLIB_PAGE;_plibPaint();});
  }
  _plibPaint();_plibLoad();
}
// A scanner types the barcode and presses Enter. One match opens the product with that size marked.
function _plibEnter(q){
  const v=q.value.trim().toUpperCase(),M=_plibD&&_plibModel();if(!v||!M)return;
  const hit=M.bars[v];
  if(hit&&hit.length===1)location.hash=_plibHref('p',hit[0].it.id,hit[0].z);
  else if(!hit&&M.by.has(v))location.hash=_plibHref('p',v);
  q.select();   // ready for the next scan
}
function _plibClick(e){
  const l=e.target.closest('a');
  if(l){delete _plib.y[l.hash];return;}   // a followed link starts at the top; Back returns to the old place
  const b=e.target.closest('[data-k]'),k=b&&b.dataset.k;
  if(k==='more')_plib.n+=_PLIB_PAGE;
  else if(k==='clear'){_plib.f={q:'',group:'',kind:'',season:'*',show:'use'};document.getElementById('plib-q').value='';}
  else if(k==='refresh'||k==='retry'){_plibLoad(k==='retry'?'failed':'all');return;}
  _plibPaint();
}

/* ── links ── */
function _plibParse(h){
  const m=/^#library(?:\/(.*))?$/.exec(h||'');if(!m)return null;
  let a;try{a=(m[1]||'').split('/').filter(Boolean).map(decodeURIComponent);}catch(e){a=[];}
  const tab=a.shift();
  return['p','web','missing'].includes(tab)&&(tab!=='p'||a[0])?{tab,a:tab==='p'?[a[0].startsWith('shopify-')?a[0]:a[0].toUpperCase(),a[1]]:a}:{tab:'products',a:[]};
}
function _plibGo(){   // the address changed, or the app has just started on one of our links
  const r=_plibParse(location.hash);
  if(!r){if(currentPage==='library'&&!location.hash)window.showPage(_plib.from);return;}
  if(!plibCanSee())return;
  if(currentPage==='library')_plib.y[_plib.h]=[window.scrollY,_plib.n];
  const old=_plib.y[location.hash]||[0,_PLIB_PAGE];
  _plib.r=r;_plib.h=location.hash;_plib.n=old[1];
  if(currentPage!=='library')window.showPage('library');else{_plibPaint();_plibLoad();}
  window.scrollTo(0,old[0]);
}
(function(){
  const show=window.showPage;
  if(typeof show!=='function')return;
  window.showPage=function(id){   // the address names the library only while it is open, and Back works both ways
    const was=currentPage,base=location.pathname+(location.search||'');
    if(id==='library'&&plibCanSee()){
      if(was!=='library')_plib.from=was||'dashboard';
      else if(location.hash!=='#library')location.hash='#library';   // the menu entry, pressed inside a product
      if(!_plibParse(location.hash))history.pushState(null,'','#library');
      _plib.r=_plibParse(location.hash);_plib.h=location.hash;history.scrollRestoration='manual';
    }
    const out=show.apply(this,arguments);
    if(was==='library'&&currentPage!=='library'){history.scrollRestoration='auto';if(_plibParse(location.hash))history.pushState(null,'',base);}
    return out;
  };
  window.addEventListener('hashchange',_plibGo);
  const start=window.startApp;
  if(typeof start==='function')window.startApp=async function(){const out=await start.apply(this,arguments);if(_plibParse(location.hash))_plibGo();return out;};
})();

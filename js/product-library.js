/* product-library.js: the Product Library, reading and showing. One place that shows every product, read by the other sections later.
   It joins, by article code: articles (the base), the daily Shopify copy (shopify_articles), the old season mark (inventory_article_meta),
   the trims (trim_templates), today's stock count, the sales totals, and the POs the app already holds. This file writes NOTHING:
   editing, approving and the product page are in js/product-library-edit.js; codes, new products, colours and tags in js/product-library-new.js; tags from a file in js/product-library-load.js; the choices and "Fill one by one" in js/product-library-fill.js;
   trims, and the small page Raees sees, in js/product-library-trims.js.
   Links: #library[?filters], #library/{new,approve,missing[/what],fill/what,web[/Category[/Sub-category]][?by=tag],trims[/ITEM],seasons,tags[/list or /load],time,changes}, #library/p/CODE[/SIZE or /a group of _PLIB_GRP].
   Few reads: the last copy is kept on the device (js/si-cache.js, cleared at sign-out); see _plibLoad and docs/claude/product-library.md. */
const _PLIB_USERS=['afnan','ammar','mustafa'],_PLIB_TRIMMERS=['raees'];   // the second list sees and changes trims only
const _PLIB_FULL_MS=12*3600000,_PLIB_CHECK_MS=5*60000,_PLIB_OVERLAP_MS=10*60000,_PLIB_PAGE=48;
const _PLIB_OLD='Not made here';   // jeans, jorts and waist sizes: old stock that is still on Shopify
// Category > sub-category > styles. The names are also what is saved (group, kind, style).
const _PLIB_TREE={
  Tops:{'T-shirts':'Round neck|V-neck|Mock neck','Baby tees':'Round neck|V-neck','Tank tops (sando)':'Round neck|V-neck',Jerseys:'Round neck|V-neck|Collar','Long-sleeve tops':'Round neck|V-neck|Mock neck',Polos:'Collar with buttons|Zip collar|Open collar',Shirts:'Button-up|Half button|Zip-up'},
  'Winter tops':{Hoodies:'Pullover|Full zip|Half zip|Quarter zip',Sweatshirts:'Round neck|Mock neck|Half zip|Quarter zip|Collar',Jackets:'Zip-up|Button-up|Pullover',Knitwear:'Round neck|V-neck|Collar|Full zip|Button-up',Henleys:'Buttoned neck'},
  'Winter bottoms':{Sweatpants:'Straight|Wide leg|Baggy|Bootcut|Cuffed',Trousers:'Straight|Wide leg|Baggy|Bootcut'},
  Bottoms:{Sweatpants:'Straight|Wide leg|Baggy|Bootcut|Cuffed',Trousers:'Straight|Wide leg|Baggy|Bootcut',Cargos:'Straight|Wide leg|Baggy|Cuffed',Shorts:'Above knee|Knee length|Below knee'},
  Accessories:{Headwear:'Caps'},
  [_PLIB_OLD]:{Denim:'Straight|Wide leg|Baggy|Bootcut',Jorts:'Knee length|Below knee',Chinos:'Straight|Wide leg|Baggy',Cargos:'Straight|Wide leg|Baggy'},
  'Not a garment':{Tips:'Tip'}};
// The tags: label, how many at most (0 = a number is typed), the choices, and what "nothing" is called when a product may have none.
// Owners change the choices in the Tags tab (settings/product_tags).
const _PLIB_TAGS={
  color:['Colour',3,'Black|White|Cream|Beige|Brown|Grey|Navy|Blue|Light blue|Green|Red|Maroon|Pink|Purple|Yellow|Orange|Rust|Teal|Taupe'],
  fabric:['Fabric',1,'Cotton|Terry|Fleece|Mesh|Knit|Polyester|Denim|Drill or twill|Suede|Corduroy|Waffle|Pique|Nylon|Leather look|Other woven|Poly-cotton|Not known'],
  gsm:['Fabric weight',0,''],
  design:['Basic or printed',3,'Basic|Printed|Embroidered|Patches|Pattern|Cut and sew'],
  washed:['Garment dye',2,'Garment dye|Acid wash|Faded|Oil wash|Gradient|Not known','No garment dye tag'],
  genre:['Genre',2,'Anime|Music|Movies and TV|Cartoon|Sport|Varsity|Cars and racing|Gaming|Art|Quote|Faith|Nature|Dark or gothic|Cities and places|Brand logo|Street graphic|Comics|Dice and luck','No genre tag'],
  method:['How it is decorated',3,'Basic|Screen print|Puff print|DTF|Embroidery|Patch or applique|All-over print|Sublimation|Not known','No decoration tag'],
  place:['Where the design is',4,'Front|Small chest|Back|Sleeve|Leg|All over|Side|Not known','No place tag'],
  sleeve:['Sleeve',1,'Short|Long|Sleeveless|Double layer','No sleeve tag'],
  cut:['Sleeve cut',1,'Normal|Raglan|Drop shoulder|Not known','No sleeve cut tag'],
  fit:['Fit',1,'Regular|Relaxed|Oversized|Boxy|Cropped|Fitted|Baggy|Not known','No fit tag'],
  wearer:['For',1,'Unisex|Women|Men|Not known'],
  details:['Details',5,'Pockets|Contrast stitching|Contrast ribbing|Side stripes|Distressed|Drawstring|Lace-up|Buttons|Zip pockets|Raw edges|Thumb holes|Pintuck or seam lines|Piping|Pinstripes|Sleeve stripes|Hem zip','No details tag']};
const _PLIB_ALONE={design:['Basic','Embroidered'],method:['Basic']};   // the first stands alone, or only with the ones after it
const _PLIB_LEAD={washed:['Garment dye','Gradient','Not known']};   // every look brings the first along, except the ones after it
const _plibLed=(k,l)=>{const w=_PLIB_LEAD[k];return w&&l.some(x=>!w.includes(x))&&!l.includes(w[0])?[w[0],...l.slice(1-_PLIB_TAGS[k][1])]:l;};
const _plibBeside=(k,x,y)=>{const l=_PLIB_ALONE[k];return!l||x===y||x!==l[0]&&y!==l[0]||l.includes(x)&&l.includes(y);};
const _PLIB_DOT={Black:'#1d1d1f',White:'#ffffff',Cream:'#f3e9d2',Beige:'#d9c3a0',Brown:'#6f4e37',Grey:'#8c8f93',Navy:'#1f2a4d',Blue:'#2b62c4','Light blue':'#9cc4ea',Green:'#3f7a4b',Red:'#c62f2f',Maroon:'#6d1f2f',Pink:'#eaa0b8',Purple:'#7450a8',Yellow:'#edc93a',Orange:'#e5832b',Rust:'#a4472a',Teal:'#1f7a7a',Taupe:'#8b7d6b'};
// Code letters > category, sub-category. The 4th column finds the row from a Shopify product type (for products with no code). The first row with the
// letters wins. The 5th says when a new product takes these letters instead of the first row of its sub-category (js/product-library-new.js).
const _PLIB_KINDS=[
  ['GP CP AP','Tops','T-shirts',/graphic|anime|raglan/],['GB CB','Tops','T-shirts',/basic/,{'tags.design':['Basic']}],['GBT','Tops','Baby tees',/baby/],['GTT ATT','Tops','Tank tops (sando)',/sando|tank/],
  ['GJ CJ AJ','Tops','Jerseys',/jersey/],['GP','Tops','Long-sleeve tops'],['GP','Tops','Polos',/polo/],['GS CS','Tops','Shirts',/(?<!sweat)shirt/],
  ['GH CH AH','Winter tops','Hoodies',/hoodie|zipper/],['GHZ','Winter tops','Hoodies',,{style:['Full zip','Half zip','Quarter zip']}],['GSH','Winter tops','Sweatshirts',/sweatshirt/],
  ['GO','Winter tops','Jackets',/jacket/],['GSW','Winter tops','Knitwear',/knit/],['GB','Winter tops','Henleys',/henley/],
  ['GC CC','Bottoms','Cargos',/cargo/],['GST AST','Bottoms','Sweatpants',/sweatpant|live in/],['GST','Bottoms','Trousers',/trouser/],['GSO ASO','Bottoms','Shorts',/shorts/],['GST AST','Winter bottoms','Sweatpants'],['GST','Winter bottoms','Trousers'],
  ['GHW','Accessories','Headwear',/cap\b|headwear/],['GCO','Sets','Co-ord sets',/co-?ord/],['GD CD AD',_PLIB_OLD,'Denim',/denim|jean/],['GJO',_PLIB_OLD,'Jorts',/jort/]];
// The one list of what a product needs, the important ones first. Key, label, 1 = important, its group on the product page, its field there, what the field asks for, the words in a sentence.
const _PLIB_CHECKS=[['pic','Picture',1,'pic','images','Add a picture','a picture'],['code','Code',1,'name','code','Give it a code','a code'],['fab','Fabric type',1,'fab','fabricTypes','Add the fabric type','a fabric type'],
  ['colour','Colour',1,'name','colour','Type the colour','a colour'],['sizes','Sizes',1,'sizes','sizes','Tick the sizes made','the sizes made'],['work','Extra work',1,'work','work','Tick the work it needs, or "No extra work"','extra work, or "No extra work"'],
  ['chart','Size chart',0,'chart','sizeChart','Not filled','a size chart'],['trims','Trims',0,'trims','trims','Not filled','trims'],['season','Season',0,'season','seasons','Not filled','a season'],['tags','Tags',0,'tags','tags','Not filled','all the main tags'],['bars','Barcodes',0,'bars','bars','Not filled','a barcode on every size']];
const _plibCap=it=>it.kind==='Headwear',_plibChecks=it=>_plibCap(it)?_PLIB_CHECKS.filter(c=>!['trims','chart'].includes(c[0])):_PLIB_CHECKS;   // a cap needs no trims and no size chart
// Is one detail filled in v, the values of _plibView? null = it cannot be known now, and that is never called missing.
function _plibHas(it,v,k){
  const D=_plibD,mine=it.id==='new',known=mine||!!D.art,w=v.work;
  const [yes,sure]={pic:()=>[v.images.length||it.s&&it.s.img,mine||D.shop],code:()=>[it.code||mine,1],fab:()=>[v.fabricTypes.some(x=>x&&x.trim()),1],colour:()=>[(v.colour||'').trim(),mine||D.sold!==undefined],sizes:()=>[v.sizes.length,mine||D.shop],
    work:()=>[w&&Object.values(w).every(x=>x.vendor.trim()),1],chart:()=>[_plibClean('sizeChart',v.sizeChart),1],trims:()=>[v.trims.some(t=>t.itemCode)&&!(it.trimsOther&&v.trims===it.trims.items),mine||D.trims],
    season:()=>[v.seasons.length,1],tags:()=>[_PLIB_MUST.every(t=>_plibTagOn(v,t)),1],bars:()=>[it.barsOk,mine||it.barsOk!==null]}[k]();
  return yes?true:known&&sure&&!(mine&&k==='bars')?false:null;   // a new product makes its own barcodes
}
const _plibTagOn=(v,k)=>[].concat(v[k==='style'?k:'tags.'+k]||[]).length>0;
/* What is missing on a product: [{k,label,imp,tab,f,ask}], the important ones first. v: the values that count, normally what the page shows now, typed or saved. The page, the cards and the lists all use this. */
function plibGaps(it,v){
  v=v||_plibView(it);if(v.active===false||v.group===_PLIB_OLD)return[];
  return[...it.id==='new'?_plibNewMust(v).filter(x=>x.k==='name'||x.k==='kind'):[],..._plibChecks(v).filter(c=>_plibHas(it,v,c[0])===false).map(([k,label,imp,grp,f,ask])=>({k,label,imp:!!imp,grp,f,ask}))];
}
const _PLIB_MUST=['style','color','fabric','design'];   // the tags that must be filled for the check "Tags"
// The chain of seasons when settings/product_seasons is not saved yet. Each ends the day before the next one starts.
const _PLIB_SEASONS=[{id:'spring',name:'Spring',start:'02-01'},{id:'summer',name:'Summer',start:'05-01'},{id:'autumn',name:'Autumn',start:'09-01'},{id:'winter',name:'Winter',start:'11-01'}];
const _PLIB_OLDMARK={winter:'Winter',summer:'Summer',all:'All season'};   // inventory_article_meta.season, shown until a product has its new seasons
const _PLIB_WORK=[['printing','Printing','Asghar Printing',3],['embroidery','Embroidery','Nisa Embroidery',3],['sublimation','Sublimation','Aqib Sublimation',3],['dye','Garment dye','Febknit',4]];   // key, name, usual vendor, days it adds
const _PLIB_SHOW=[['use','In use'],['miss','Missing details'],['wait','Not approved'],['draft','Not saved yet'],['shop','Only on Shopify'],['app','Not on Shopify'],['nocode','No code yet'],['two','Code used for two products'],['old','Retired'],['every','Everything']];
const _PLIB_SIZES=['XXXS','XXS','XS','S','M','L','XL','2XL','3XL','4XL'];
const _PLIB_PARTS={art:'products',shop:'the Shopify copy',season:'the old season marks',sea:'the season list',tg:'the tag list',trims:'trims',stock:'Shopify pieces',sold:'sales'};

const _PLIB_FACETS=['cat','sub','style','season',...Object.keys(_PLIB_TAGS)];   // what the list can be filtered by; the names are used in the link
const _plibNoF=()=>({q:'',show:'use',t:{}});
let _plib={r:{tab:'products',a:[]},f:_plibNoF(),n:_PLIB_PAGE,y:{},from:'dashboard',tick:new Set(),up:{},who:'',fx:{color:1,fabric:1,design:1},jn:new Set(),one:new Set(),back:'#library',list:null,seen:{},fq:''};   // one: products whose changes go to "Only this colour". What is on screen
let _plibD=null;             // the data: {art,shop,noCode,season,sea,tg,trims,stock,sold} plus P[part]={full,at,err}
let _plibRun=null,_plibRan=0,_plibCopy=null,_plibM=null,_plibMKey=[];

/* ── small helpers ── */
function plibCanEdit(){return typeof session!=='undefined'&&!!session&&_PLIB_USERS.includes(session.u);}
function plibCanTrim(){return plibCanEdit()||typeof session!=='undefined'&&!!session&&_PLIB_TRIMMERS.includes(session.u);}
function plibCanSee(){return plibCanTrim()||(typeof qaCanLook==='function'&&qaCanLook());}   // the test login looks only (shared check, js/shared.js); plibCanTrim keeps every change with the people who may make it
const _plibOwner=()=>!!session&&(session.u==='afnan'||session.u==='ammar');   // they change the lists and load tags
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
  if(/^https:\/\/res\.cloudinary\.com\//.test(u))return u.replace('/image/upload/','/image/upload/c_limit,w_'+w+',f_auto,q_auto/');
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
  async art(D,full,at){
    const t=new Date().toISOString(),out=await _plibChanged('articles',D.art,full,new Date(at-_PLIB_OVERLAP_MS).toISOString(),r=>r);
    Object.values(D.art||{}).forEach(r=>{if(r.updatedAt>t)out[r.id]=r;});   // saved here while this read was on its way
    D.art=out;
  },
  async sea(D,full){if(full){const s=await _plibDoc('settings','product_seasons');D.sea={list:s&&s.list||null,at:s&&s.updatedAt||''};}},
  async tg(D,full){if(full){const s=await _plibDoc('settings','product_tags');D.tg={lists:s&&s.lists||{},at:s&&s.updatedAt||''};}},
  async season(D,full,at,force){
    if(!force&&typeof _siMetaState!=='undefined'&&_siMetaState==='ok'){D.season={};_siMeta.forEach((m,c)=>{D.season[c]=m.season||'';});return;}   // Inventory Intel already holds it
    D.season=await _plibChanged('inventory_article_meta',D.season,full,at-_PLIB_OVERLAP_MS,r=>r.season||'');
  },
  async shop(D,full){   // the copy is made once a day: read it again only when its stamp has moved
    const m=await _plibDoc('shopify_sync_meta','articles_rollup'),t=m&&m.last_success_at,ms=t&&t.toMillis?t.toMillis():0;
    if(D.shop&&(ms?ms===D.shopAt:!full))return;
    const rows=await _plibDocs(collection(db,'shopify_articles')),shop={};
    rows.forEach(r=>{shop[r.id]={status:r.status||'',ids:r.product_ids||[],waist:r.size_axis==='waist',img:r.image_url||'',titles:r.product_titles||[],sizes:r.sizes_seen||[],v:r.variants||null};});
    D.shop=shop;D.shopAt=ms;D.noCode=(m&&m.unkeyed_products)||[];
  },
  async trims(D,full,at,force){   // every save sets updatedAt, so between two full reads only the changed ones are read
    if(full&&!force)await _plibStoreWait();
    const t=Date.now(),held=full&&!force&&typeof allTemplates!=='undefined'&&allTemplates.length&&!_storeLoadErrors.trim_templates&&t-_storeTplAt<_PLIB_FULL_MS?allTemplates:null;   // the Store has read them all already, today
    const col=collection(db,'trim_templates'),rows=full&&!held?await _plibDocs(col):await _plibDocs(query(col,where('updatedAt','>',(held?_storeTplAt:at)-_PLIB_OVERLAP_MS)));
    const T=full?{}:Object.assign({},D.trims);(held||[]).forEach(r=>_plibTrimPut(T,r._id,r));rows.forEach(r=>_plibTrimPut(T,r.id,r));
    Object.values(D.trims||{}).forEach(o=>{if(o.up>t)_plibTrimPut(T,o.id,{productCode:o.code,productName:o.name,items:o.items,log:o.log,updatedAt:o.up});});   // saved here while this read was on its way
    D.trims=T;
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
// The trim lists by product code. When a code has several, the first by id is the one the Store uses.
function _plibTrimPut(T,id,t){
  const code=t.productCode,o=T[code];if(!code)return;
  Object.keys(T).forEach(k=>{if(T[k].id===id&&k!==code)delete T[k];});
  if(o&&(o.id<id||o.id===id&&o.up>(t.updatedAt||0))){if(o.id<id)o.more=true;return;}
  T[code]={id,code,name:t.productName||'',items:t.items||[],log:t.log||[],up:Number(t.updatedAt)||0,more:!!o&&(o.more||o.id!==id)};
}
const _PLIB_TRIM_PARTS=['art','shop','trims','sold'];   // what the trims page needs; sales only put the best sellers first
// The copy kept on this device, once.
function _plibOpenCopy(){
  return _plibCopy=_plibCopy||(async()=>{
    if(_plibD)return;
    const c=window.siCache?await window.siCache.get('plib2'):null;if(!c&&window.siCache&&window.siCache.del)window.siCache.del('plib1');/* the copy of the first version had other fields */
    _plibD=(c&&c.value)||{P:{}};_plibM=null;_plibPaint();
  })();
}
async function _plibRead(k,force,full){   // one part; full: all of it or only what changed, worked out here when not given
  const D=_plibD,p=D.P[k]=D.P[k]||{full:0,at:0},t=Date.now();
  if(force==='failed'&&!p.err)return;
  if(full===undefined)full=!!force||!D[k]||t-p.full>_PLIB_FULL_MS;
  try{await _PLIB_READ[k](D,full,p.at,force);p.at=t;if(full)p.full=t;p.err='';}
  catch(e){p.err=(e&&(e.code||e.message))||'failed';console.warn('[library] '+k+':',p.err);}
  _plibM=null;_plibPaint();
}
// Only the product records, for another section (Production Ops, Standards). old: the new read failed, so this is the last saved copy.
async function plibArticlesLoad(){await _plibOpenCopy();await(_plibRun||_plibRead('art'));_plibKeep();}
// The barcodes, names and sizes, for Receive stock (js/receive-stock.js). bars is the list's own table, so an old or a duplicate barcode means the same there as here.
async function plibBarsLoad(){await _plibOpenCopy();await(_plibRun||Promise.all(['art','shop'].map(k=>_plibRead(k))));_plibKeep();}
function plibBars(){   // null: never read on this device
  if(!_plibD||!_plibD.art||!_plibD.shop)return null;
  const M=_plibModel(),list=M.items.filter(i=>i.code&&!i.ret).map(i=>({a:i.code,name:i.name,sizes:i.sizes,text:i.text}));
  return{bars:M.bars,list,byCode:new Map(M.items.filter(i=>i.code).map(i=>[i.code,{a:i.code,name:i.name,sizes:i.sizes}]))};
}
function plibArticles(){
  const l=_plibD&&_plibD.art&&Object.values(_plibD.art),bad=!!(_plibD&&_plibD.P.art&&_plibD.P.art.err);
  return{state:l?l.length?'ok':'empty':bad?'failed':'loading',list:l||null,old:bad};
}
// force: '' = what is due, 'all' = the Refresh button, 'failed' = Try again reads only the parts that failed.
function _plibLoad(force){
  if(_plibRun)return _plibRun;
  if(!force&&Date.now()-_plibRan<_PLIB_CHECK_MS)return Promise.resolve();
  _plibRan=Date.now();
  _plibRun=(async()=>{
    await _plibOpenCopy();
    await Promise.all(Object.keys(_PLIB_READ).filter(k=>plibCanEdit()||_PLIB_TRIM_PARTS.includes(k)).map(k=>_plibRead(k,force)));
    _plibKeep();
  })().finally(()=>{_plibRun=null;_plibPaint();});
  _plibPaint();
  return _plibRun;
}

/* ── the list: one row per code, worked out once per change ── */
const _plibPOs=()=>typeof allPOs!=='undefined'?allPOs:[];
const _plibPosOk=()=>typeof _posLoadAt!=='undefined'&&_posLoadAt!==null&&!(_posLoadFailed||[]).includes('pos');
function _plibKind(code,type,waist){
  const p=(/^[A-Z]+/.exec(code||'')||[''])[0],r=_PLIB_KINDS.find(k=>p?k[0].split(' ').includes(p):k[3]&&k[3].test(String(type).toLowerCase()))||['','Other','Not sorted yet'];
  return[waist?_PLIB_OLD:r[1],r[2]];
}
// One list of choices. k is a tag, or 'Tops > T-shirts' for its styles: the list in the code, then what the owners changed: lists[k]={add:[],names:{id:shown},hide:[]}.
const _plibOwn=k=>_plibD&&_plibD.tg&&_plibD.tg.lists[k]||{};
const _plibList=k=>{const [c,s]=k.split(' > '),o=_plibOwn(k),d=s?(_PLIB_TREE[c]||{})[s]:(_PLIB_TAGS[k]||[])[2];return[...(d?d.split('|'):[]),...o.add||[]].map(id=>({id,name:_plibName(k,id),off:(o.hide||[]).includes(id)}));};
const _plibName=(k,id)=>(_plibOwn(k).names||{})[id]||id;
const plibApproved=a=>!!(a&&a.approved);   // is this article record approved, so a new PO may use it? For the other sections too
// Fabric type and extra work, from the newest PO of this product. Only a suggestion until one of the three approves it.
function _plibFromPO(mine,pos){
  const po=mine[0];
  if(!po)return{other:pos.length?pos[0]:null};
  const j=po.jobCopies,e=po.embellishment,has=j?{printing:j.printing,embroidery:j.embroidery,sublimation:!!(po.work&&po.work.sublimation),dye:j.washing}:{},unsure=!!(e&&e.required)&&!has.printing&&!has.embroidery&&!has.sublimation,work={};   // sublimation has no job copy: New PO saves it in work
  _PLIB_WORK.forEach(([k,,vendor])=>{if(has[k])work[k]={vendor};});   // an old PO's washing copy is garment dye
  return{id:po.id||po.fbKey,fab:String(po.fabric||'').trim(),unsure,work:(j||e)&&!unsure?work:null};
}
const _plibWorkText=w=>_PLIB_WORK.filter(k=>w[k[0]]).map(k=>k[1]).join(', ')||'No extra work';
function _plibModel(){
  const D=_plibD||{P:{}},pos=_plibPOs(),key=[pos,pos.length,_plibPosOk(),typeof allCustomProducts!=='undefined'?allCustomProducts:0];
  if(_plibM&&key.every((k,i)=>k===_plibMKey[i]))return _plibM;
  const art=D.art||{},shop=D.shop||{},items=[],bars={},byCode={},newList={};
  if(typeof getProductCatalog==='function')getProductCatalog().forEach(p=>{newList[String(p.code).toUpperCase()]=p.name;});
  [...pos].sort((a,b)=>(b.ts||0)-(a.ts||0)).forEach(p=>{const c=String(p.code||'').trim().toUpperCase();if(c&&p.poStatus!=='cancelled')(byCode[c]=byCode[c]||[]).push(p);});
  const link={},fam={};(D.noCode||[]).forEach(p=>{link[p.product_id]=p;});
  const add=(id,code,a,s,type,free)=>{
    const titles=s?s.titles:[],mine=a&&a.name||'',name=mine&&(!titles.length||(a.log||[]).some(l=>l.f==='name')||titles.some(t=>_plibSame(t,mine)))?mine:titles[0]||mine||code;
    const was=(a&&a.log||[]).filter(l=>l.f==='name'&&l.from&&l.from!=='empty').map(l=>l.from),is=n=>[name,...was].some(x=>_plibSame(x,n));   // its names from before it was renamed here
    const title=titles.find(t=>_plibSame(t,name))||titles.find(is)||titles[0],real=[mine,title].filter(Boolean);   // what this product is called today
    const names=[['Product list',mine],...[title,...titles.filter(t=>!_plibSame(t,name)&&t!==title)].map(t=>['Shopify',t]),['Old product list',newList[code]]].filter(n=>n[1]);
    const [g,k]=_plibKind(code,type,s&&s.waist),stock=!D.stock?null:free?(free.some(v=>v in D.stock.rest)?free.reduce((o,v)=>o+(D.stock.rest[v]||0),0):null):D.stock.by[code]||null;
    const it={id,code,name,real:[...real,...was],two:code&&names.some(n=>!is(n[1]))?names:null,a,s,group:a&&a.group||g,kind:a&&a.kind||k,style:a&&a.style||'',tags:a&&a.tags||{},family:a&&a.family||'',seasons:D.art?a&&a.seasons||[]:null,old:D.season&&D.season[code]||'',
      ret:!!a&&a.active===false,img:a&&a.images&&a.images[0]||s&&s.img||'',work:a&&a.work||null,sold:D.sold&&D.sold[code]?D.sold[code].n:null,colour:a&&a.colour||(D.sold&&D.sold[code]?D.sold[code].colour:''),pos:byCode[code]||[]};
    const ours=p=>p.sheetVersion>0||(title&&!is(title)?_plibSame(title,p.name):real.length>0&&is(p.name));   // New PO writes the code itself. An older PO has a typed name: it must be the name in Shopify, or without one the library's, and the names before a logged change count when the product still has them
    it.mine=it.pos.filter(ours);it.others=it.pos.filter(p=>!ours(p));   // others: under this code with another name. Never counted, never learnt from
    it.po=code?_plibFromPO(it.mine.filter(p=>p.poType!=='sample'),it.pos.filter(p=>p.poType!=='sample')):{};   // a sample teaches nothing about fabric, vendors or sizes
    it.wait=!!code&&!!D.art&&!it.ret&&it.group!==_PLIB_OLD&&!plibApproved(a);
    it.fab=a&&a.fabricTypes&&a.fabricTypes.length?a.fabricTypes.join(', '):'';
    it.stock=stock&&typeof stock==='object'?stock:null;
    it.pieces=it.stock?Object.values(it.stock).reduce((x,y)=>x+y,0):typeof stock==='number'?stock:null;
    const v={};Object.entries(s&&s.v||{}).forEach(([z,x])=>{(v[_plibSize(z)]=v[_plibSize(z)]||[]).push(x,...x.also||[]);});
    const shopZ=[...Object.keys(v),...(s?s.sizes:[]).map(_plibSize),...Object.keys(it.stock||{})],own=a&&a.bars||{};
    it.sizes=[...new Set([...shopZ,...a&&a.sizes||[],...Object.keys(own)])].sort((x,y)=>_plibOrder(x)-_plibOrder(y));
    it.made=a&&a.sizes||it.sizes;   // a size switched off keeps its pieces and barcode, so it stays in it.sizes
    it.v=v;
    Object.entries(v).forEach(([z,l])=>l.forEach(x=>{if(x.barcode)(bars[x.barcode.toUpperCase()]=bars[x.barcode.toUpperCase()]||[]).push({it,z});}));
    Object.entries(own).forEach(([z,x])=>{const l=bars[x]=bars[x]||[];if(!l.some(h=>h.it===it&&h.z===z))l.push({it,z});});   // the app's own barcode still opens the product when Shopify's is another one
    it.f={cat:[it.group],sub:[it.kind],style:[it.style||'-'],season:!it.seasons?[]:!it.seasons.length?['-']:_plibSeasons().every(x=>it.seasons.includes(x.id))?[...it.seasons,'all']:it.seasons};
    Object.keys(_PLIB_TAGS).forEach(k=>{const x=it.tags[k];it.f[k]=!D.art?[]:Array.isArray(x)?x.length?x:['-']:x?[String(x)]:['-'];});
    if(it.family)(fam[it.family]=fam[it.family]||[]).push(it);
    const t=D.trims&&D.trims[code];
    it.tpl=t||null;it.trims=t&&t.items.length?t:null;it.trimsOther=!!it.trims&&!!t.name&&!it.real.some(n=>_plibSame(n,t.name));
    items.push(it);
  };
  [...new Set([...Object.keys(art),...Object.keys(shop)])].sort().forEach(c=>{
    const p=!shop[c]&&art[c]&&art[c].shopifyProductId&&link[art[c].shopifyProductId];   // it has its code here, but the code is not typed in Shopify yet: one row
    if(p)delete link[p.product_id];
    add(c,c,art[c],p?{titles:[p.title],status:p.status,img:p.image_url,sizes:[],v:null}:shop[c],'',p?p.variant_ids||[]:null);
  });
  Object.values(link).forEach(p=>add('shopify-'+p.product_id,'',null,{titles:[p.title],status:p.status,img:p.image_url,sizes:[],v:null},p.product_type,p.variant_ids||[]));
  items.forEach(it=>{   // true, false, or null when it cannot be known now
    const {a,s,po}=it;
    it.barsOk=!D.shop||(s&&!s.v&&!(a&&a.bars))?null:it.made.length>0&&it.made.every(z=>_plibBar1(it,z,bars).ok);
    const v=_plibView(it,true),gaps=plibGaps(it,v);   // only what is saved counts here
    it.ok=Object.fromEntries(_PLIB_CHECKS.map(c=>[c[0],_plibHas(it,v,c[0])]));
    it.miss=gaps.map(g=>g.k);it.need=gaps.filter(g=>g.imp).length;
    it.text=[it.name,...(it.two||[]).map(n=>n[1]),it.code,it.colour,it.fab||po.fab,..._PLIB_FACETS.slice(4).flatMap(k=>it.f[k].filter(x=>x!=='-').map(x=>_plibName(k,x))),...Object.values(it.v).flat().map(x=>x.barcode),...Object.values(a&&a.bars||{})].join(' ').toLowerCase();
  });
  const known=items.reduce((n,i)=>n+(i.pieces||0),0),total=D.stock?[D.stock.rest,...Object.values(D.stock.by)].reduce((n,o)=>n+Object.values(o).reduce((x,y)=>x+y,0),0):null;
  _plibMKey=key;
  return _plibM={items,bars,fam,fabs:[...new Set([...items.flatMap(i=>i.a&&i.a.fabricTypes||[]),...pos.map(p=>String(p.fabric||'').trim())].filter(Boolean))].sort(),by:new Map(items.map(i=>[i.id,i])),total,loose:total===null?null:total-known};
}
function _plibBar1(it,z,bars){
  const l=it.v[z]||[],shop=l.map(x=>x.barcode).filter(Boolean),own=it.a&&it.a.bars&&it.a.bars[z]||'',b=shop.length?shop:own&&!l.length?[own]:[],old=own&&!b.includes(own)?own:'';
  if(!b.length)return{ok:false,old,text:it.s&&!it.s.v?'Not known yet':'Missing'};
  const twice=b.find(x=>bars[x.toUpperCase()].length>1),where=twice?bars[twice.toUpperCase()].filter(x=>x.it!==it||x.z!==z).map(x=>(x.it===it?'':x.it.code+' ')+x.z):[];
  return{ok:!twice,old,code:b.join(', '),text:twice?'Used twice'+(where.length?', also '+[...new Set(where)].join(', '):''):shop.length?'From Shopify':'Ours, not on Shopify yet'};
}
// The products that match, and for each choice how many there would be with it. A product that fails only one filter counts for the choices of that filter.
function _plibFind(M){
  const f=_plib.f,q=f.q.trim().toLowerCase(),on=Object.entries(f.t),L=[],n={};
  const show={use:i=>!i.ret,miss:i=>i.miss.length,wait:i=>i.wait,draft:i=>_plibDrafts()[i.id],shop:i=>_plibD.art&&!i.a&&i.code,app:i=>_plibD.shop&&!i.s,nocode:i=>!i.code,two:i=>i.two,old:i=>i.ret,every:()=>true}[f.show];
  M.items.forEach(i=>{
    if(q&&!i.text.includes(q)||!show(i))return;
    const no=on.filter(([k,l])=>!l.some(v=>i.f[k].includes(v)));if(no.length>1)return;
    if(!no.length)L.push(i);
    (no.length?[no[0][0]]:_PLIB_FACETS).forEach(k=>i.f[k].forEach(v=>{n[k+'|'+v]=(n[k+'|'+v]||0)+1;}));
  });
  return{L:_plibBest(L),n};
}
const _plibBest=L=>L.sort((a,b)=>(b.sold||0)-(a.sold||0)||(a.code<b.code?-1:1));

/* ── the page ── */
const _plibTag=(t,c)=>`<span class="plib-tag ${c||''}">${_plibEsc(t)}</span>`;
const _plibPic=(it,w,none)=>`<span class="plib-pic"><i>${none||(it.code?_plibEsc(it.code):'No code')}</i>${_plibImg(it.img,w)?`<img src="${_plibEsc(_plibImg(it.img,w))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`:''}</span>`;
const _plibSeasons=()=>_plibD&&_plibD.sea&&_plibD.sea.list||_PLIB_SEASONS;
const _plibSeaCols=()=>[..._plibSeasons().map(s=>[s.id,s.name]),['all','All year'],['-','Not marked yet']];
const _plibSea=it=>!it.seasons?'Season not loaded':!it.seasons.length?it.old?'Old mark: '+_PLIB_OLDMARK[it.old]:'Not marked yet':it.f.season.includes('all')?'All year':_plibSeasons().filter(s=>it.seasons.includes(s.id)).map(s=>s.name).join(', ');
const _plibLabel=id=>(_PLIB_CHECKS.find(c=>c[0]===id)||['',''])[1];
function _plibState(it){
  if(it.ret)return _plibTag('Retired');
  if(it.group===_PLIB_OLD)return _plibTag('Old stock');
  if(!_plibD.art)return _plibTag('Details not loaded');
  const C=_plibChecks(it),I=C.filter(c=>c[2]),n=I.filter(c=>it.ok[c[0]]===true).length,less=it.miss.length-it.need,more=less?`<small>${less} less important not filled</small>`:'';
  return it.need?`<span class="plib-done" title="Missing: ${it.miss.map(_plibLabel).join(', ')}"><i><b style="width:${100*n/I.length}%"></b></i>${n} of ${I.length} important${more}</span>`:C.some(c=>it.ok[c[0]]===null)?_plibTag('Nothing missing so far'):less?`<span class="plib-done" title="Not filled: ${it.miss.map(_plibLabel).join(', ')}">${_plibTag('Important ones filled','ok')}${more}</span>`:_plibTag('Complete','ok');
}
function _plibCard(it,G){   // G: the colours of this product that are on the list, when it is grouped
  const where=!it.code?'':!it.s&&_plibD.shop?_plibTag('Not on Shopify'):!it.a&&_plibD.art?_plibTag('Only on Shopify','warn'):it.s&&it.s.status!=='active'?_plibTag('Shopify: '+it.s.status):'';
  const many=G&&G.length>1,left=many?G.filter(i=>i.need).length:0,B=_plib.bk,p=many?G.some(i=>i.pieces!==null)?G.reduce((n,i)=>n+(i.pieces||0),0):null:it.pieces;
  const html=`${_plibPic(it,400)}<span class="plib-in"><b class="plib-nm">${_plibEsc(many?_plibBase(it.name):it.name)}</b>${many?`<span class="plib-cd">${_plibWords(G.length,'colour')}</span><span class="plib-dots">${G.slice(0,9).map(i=>_plibDot(i)).join('')}</span>`:`<span class="plib-cd">${it.code?_plibEsc(it.code):'No code yet'}</span>
    <span class="plib-mute">${it.made.length?_plibEsc(it.made.join(' ')):'No sizes'}</span>`}<span class="plib-line"><span><b>${_plibNum(p)}</b>${p===null?'':' in Shopify'}</span><span class="plib-mute">${_plibEsc(_plibSea(it))}</span></span>
    <span class="plib-tags">${many?left?_plibTag(left===1?'1 colour misses something important':left+' colours miss something important'):_plibTag('Important ones filled','ok'):_plibState(it)+where+(it.two?_plibTag('Two names','warn'):'')}${(many?G:[it]).some(i=>_plibDrafts()[i.id])?_plibTag('Not saved yet','warn'):''}</span></span>`;
  return B?`<li><label class="plib-card pick"><input type="checkbox" id="plib-b-${_plibEsc(it.id)}" data-n="pick" data-b="${_plibEsc(it.id)}"${B.ids.has(it.id)?' checked':''}${it.code?'':' disabled'} aria-label="Choose ${_plibEsc(it.name)}">${html}</label></li>`:`<li><a class="plib-card" href="${_plibHref('p',it.id)}">${html}</a></li>`;
}
const _plibBase=n=>String(n||'').split('|')[0].trim();   // "Name | Colour": the name before the colour
const _plibDot=i=>{const c=/^#[0-9a-f]{6}$/i.test(i.a&&i.a.hex)?i.a.hex:_PLIB_DOT[(i.tags.color||[])[0]];return`<i class="plib-dot${c?'':' no'}" title="${_plibEsc(_plibColour(i))}"${c?` style="background:${c}"`:''}></i>`;};
const _plibColour=i=>i.colour||i.name.split('|')[1]&&i.name.split('|')[1].trim()||i.code;
const _plibCards=(L,F)=>`<ol class="plib-grid">${L.slice(0,_plib.n).map(i=>_plibCard(i,F&&F.get(i.family))).join('')}</ol>${_plibMore(L)}`;
const _plibSelect=(k,label,o,v)=>`<select id="plib-f-${k}" data-f="${k}" aria-label="${label}">${o.map(([x,t])=>`<option value="${_plibEsc(x)}"${v===x?' selected':''}>${_plibEsc(t)}</option>`).join('')}</select>`;
function _plibGroups(M){const o=[...Object.keys(_PLIB_TREE),'Sets','Other'];return[...new Set(M.items.map(i=>i.group))].sort((a,b)=>o.indexOf(a)-o.indexOf(b));}

/* ── filters. They are kept in the link, so Back, a reload and a shared link show the same list ── */
function _plibLink(f){
  const p=new URLSearchParams();if(f.show!=='use')p.set('show',f.show);if(f.q)p.set('q',f.q);
  Object.entries(f.t).forEach(([k,l])=>l.forEach(v=>p.append(k,v)));
  const s=p.toString();return'#library'+(s?'?'+s:'');
}
function _plibFrom(s){
  const p=new URLSearchParams(s||''),f=_plibNoF();
  if(_PLIB_SHOW.some(x=>x[0]===p.get('show')))f.show=p.get('show');
  f.q=(p.get('q')||'').slice(0,80);_PLIB_FACETS.forEach(k=>{const l=[...new Set(p.getAll(k))].slice(0,30);if(l.length)f.t[k]=l;});return f;
}
const _plibTo=(show,t)=>_plibEsc(_plibLink({q:'',show,t}));   // a link to the list with these filters
function _plibFilter(f){_plib.f=f;_plib.n=_PLIB_PAGE;const h=_plibLink(f);if(h!==location.hash)history.pushState(null,'',h);_plib.h=h;_plibPaint();}
function _plibToggle(k,v,one){   // tick or untick one choice; one = only one at a time
  const f=_plib.f,t=Object.assign({},f.t),l=t[k]||[];
  t[k]=one?v?[v]:[]:l.includes(v)?l.filter(x=>x!==v):[...l,v];if(!t[k].length)delete t[k];
  if(k==='cat'){delete t.sub;delete t.style;}if(k==='sub')delete t.style;
  _plibFilter({q:f.q,show:f.show,t});
}
const _plibFacet=k=>({cat:'Category',sub:'Sub-category',style:'Style',season:'Season'})[k]||_PLIB_TAGS[k][0];
function _plibVal(k,v){
  if(k==='season')return(_plibSeaCols().find(c=>c[0]===v)||[0,v])[1];
  if(v==='-')return(_PLIB_TAGS[k]||[])[3]||'Not filled';
  const t=_plib.f.t;return k==='gsm'?v+' gsm':k==='style'&&t.cat&&t.sub?_plibName(t.cat[0]+' > '+t.sub[0],v):_plibName(k,v);
}
const _plibOrd=k=>{const o=k==='season'?_plibSeaCols().map(c=>c[0]):k==='style'?Object.values(_PLIB_TREE).flatMap(s=>Object.values(s).join('|').split('|')):_plibList(k).map(x=>x.id),at=v=>v==='-'?999:(o.indexOf(v)+1||998);return(a,b)=>at(a)-at(b)||(a<b?-1:1);};
function _plibPanel(n,count){
  const t=_plib.f.t;
  return`<aside id="plib-fp" class="plib-fp" aria-label="Filters" data-p="panel"><div class="plib-fh"><b>Filters</b><button data-k="panel">Close</button></div>${_PLIB_FACETS.slice(2).map(k=>{
    const l=[...new Set([...Object.keys(n).filter(x=>x.startsWith(k+'|')).map(x=>x.slice(k.length+1)),...t[k]||[]])].sort(_plibOrd(k)),open=!!_plib.fx[k]||!!t[k];
    if(!l.length||l.length===1&&l[0]==='-')return'';
    return`<div class="plib-fs"><button class="plib-ft" id="plib-x-${k}" data-k="fold" data-v="${k}" aria-expanded="${open}">${_plibFacet(k)}${t[k]?`<b>${t[k].length}</b>`:''}</button>${open?l.map(v=>`<label class="plib-fv"><input type="checkbox" id="plib-v-${_plibEsc(k+'-'+v)}" data-fk="${k}" data-fv="${_plibEsc(v)}"${(t[k]||[]).includes(v)?' checked':''}>${k==='color'&&_PLIB_DOT[v]?`<i class="plib-dot" style="background:${_PLIB_DOT[v]}"></i>`:''}<span>${_plibEsc(_plibVal(k,v))}</span><small>${_plibNum(n[k+'|'+v]||0)}</small></label>`).join(''):''}</div>`;}).join('')}
    <div class="plib-fe"><button data-k="clear">Clear all</button><button class="key" data-k="panel">Show ${_plibWords(count,'product')}</button></div></aside>`;
}
const _plibOn=k=>{try{return localStorage.getItem('groovy-plib-'+k);}catch(e){return null;}};   // a choice kept on this device
function _plibProducts(M){
  const f=_plib.f,t=f.t,{L,n}=_plibFind(M),hit=M.bars[f.q.trim().toUpperCase()],g=(t.cat||[])[0]||'',picks=Object.entries(t).flatMap(([k,l])=>l.map(v=>[k,v]));
  const open=_plib.fo==null?window.innerWidth>=1200:_plib.fo,grp=_plibOn('group')==='1'&&!_plib.bk;let R=L,F=null;
  if(grp){F=new Map();R=L.filter(i=>{if(!i.family)return true;const x=F.get(i.family);if(x)x.push(i);else F.set(i.family,[i]);return!x;});}   // the best seller stands for its colours
  const subs=[...new Set(M.items.filter(i=>i.group===g).map(i=>i.kind))].sort();
  return`<div class="plib-top" data-p="bar"><div class="plib-bar"><button data-k="panel" aria-expanded="${open}">Filters${picks.length?` (${picks.length})`:''}</button>${_plibSelect('show','Show',_PLIB_SHOW,f.show)}${_plibSelect('cat','Category',[['','All categories'],..._plibGroups(M).map(x=>[x,x])],g)}${g?_plibSelect('sub','Sub-category',[['','All of '+g],...subs.map(k=>[k,k])],(t.sub||[])[0]||''):''}
      <label class="plib-ck"><input type="checkbox" id="plib-grp" data-keep="group"${_plibOn('group')==='1'?' checked':''}${_plib.bk?' disabled':''}><span>Group colours</span></label><button data-k="bulk" aria-pressed="${!!_plib.bk}">${_plib.bk?'Stop choosing':'Change several'}</button><button data-k="xls">Excel</button><button data-k="pdf">PDF</button>
      <span class="plib-mute" role="status">${grp&&R.length<L.length?_plibWords(R.length,'product')+', '+_plibWords(L.length,'colour'):_plibWords(L.length,'product')}${_plibD.sold?'<i>, best sellers first</i>':''}</span></div>
    ${picks.length||f.q||f.show!=='use'?`<div class="plib-chips" aria-label="Active filters">${f.q?`<button data-k="unq">Search: ${_plibEsc(f.q)} <i>&times;</i></button>`:''}${f.show!=='use'?`<button data-k="unshow">${_plibEsc(_PLIB_SHOW.find(x=>x[0]===f.show)[1])} <i>&times;</i></button>`:''}${picks.map(([k,v])=>`<button data-k="un" data-v="${_plibEsc(k+'|'+v)}" aria-label="Remove ${_plibEsc(_plibFacet(k)+': '+_plibVal(k,v))}">${_plibFacet(k)}: ${_plibEsc(_plibVal(k,v))} <i>&times;</i></button>`).join('')}<button class="all" data-k="clear">Clear all</button></div>`:''}</div>
    ${open?'<div class="plib-two">'+_plibPanel(n,L.length):''}<div data-p="list">${hit&&hit.length>1?`<p class="plib-note warn">This barcode is on ${hit.length} sizes: ${hit.map(h=>_plibEsc(h.it.code+' '+h.z)).join(', ')}. Open the right one below.</p>`:''}
    ${R.length?_plibCards(R,F):`<p class="plib-empty">No product matches. <button data-k="clear">Clear search and filters</button></p>`}</div>${open?'</div>':''}`;
}
/* ── the web: category > sub-category > style, split by season or by any tag. Every number opens its products.
   Retired products are one group of their own, so every product and every piece is counted once ── */
function _plibWeb(M,g,k){
  const D=_plibD,by=_PLIB_FACETS.slice(3).includes(_plib.r.by)?_plib.r.by:'season',grp=i=>i.ret?'Retired':i.group,sum=L=>L.some(i=>i.pieces!==null)?L.reduce((n,i)=>n+(i.pieces||0),0):null;
  const q=by==='season'?'':'?by='+by,A=M.items.filter(i=>(!g||grp(i)===g)&&(!k||i.kind===k)),vals=L=>by==='season'?_plibSeaCols().map(c=>c[0]):[...new Set(L.flatMap(i=>i.f[by]))].sort(_plibOrd(by));
  const cells=(L,V,show,t)=>{const a=(n,x)=>n?`<a href="${_plibTo(show,Object.assign({},t,x))}">${_plibNum(n)}</a>`:'0';return`<td class="n">${a(L.length)}</td><td class="n">${_plibNum(sum(L))}</td>${V.map(v=>`<td class="n">${D.art?a(L.filter(i=>i.f[by].includes(v)).length,{[by]:[v]}):'-'}</td>`).join('')}`;};
  const box=(title,href,L,rows,show,t,note)=>{const V=vals(L);return`<section class="plib-box${V.length>7?' wide':''}"><h2>${href?`<a href="${_plibEsc(href)}">${_plibEsc(title)}</a>`:_plibEsc(title)}</h2>${note||''}<div class="plib-tw"><table class="plib-t plib-wt"><thead><tr><td></td><th class="n">Products</th><th class="n">Pieces</th>${V.map(v=>`<th class="n">${_plibEsc(_plibVal(by,v))}</th>`).join('')}</tr></thead><tbody>${rows.map(([name,R,x,to])=>`<tr><th scope="row">${to?`<a href="${_plibEsc(to)}">${_plibEsc(name)}</a>`:_plibEsc(name)}</th>${cells(R,V,show,Object.assign({},t,x))}</tr>`).join('')}<tr class="sum"><th scope="row">Total</th>${cells(L,V,show,t)}</tr></tbody></table></div></section>`;};
  const kinds=L=>[...new Set(L.map(i=>i.kind))].sort(),styles=(c,s,L)=>[...new Set(L.map(i=>i.f.style[0]))].sort(_plibOrd('style')).map(v=>[v==='-'?'Not filled':_plibName(c+' > '+s,v),L.filter(i=>i.f.style[0]===v),{style:[v]}]);
  const groups=[..._plibGroups(M).filter(x=>M.items.some(i=>grp(i)===x)),...M.items.some(i=>i.ret)?['Retired']:[]],old=x=>x==='Retired',base=x=>old(x)?{}:{cat:[x]};
  const boxes=g?kinds(A).map(s=>{const L=A.filter(i=>i.kind===s);return box(s,k?'':_plibHref('web',g,s)+q,L,styles(g,s,L),old(g)?'old':'use',Object.assign(base(g),{sub:[s]}));})
    :groups.map(x=>{const L=A.filter(i=>grp(i)===x);return box(x,_plibHref('web',x)+q,L,kinds(L).map(s=>[s,L.filter(i=>i.kind===s),{sub:[s]},_plibHref('web',x,s)+q]),old(x)?'old':'use',base(x),x===_PLIB_OLD?'<p class="plib-mute">Jeans, jorts and waist sizes. Old stock that is still on Shopify.</p>':'');});
  return`<div class="plib-bar"><nav class="plib-crumb" aria-label="Where you are">${g?`<a href="${_plibEsc('#library/web'+q)}">All categories</a><span>/</span>${k?`<a href="${_plibEsc(_plibHref('web',g)+q)}">${_plibEsc(g)}</a><span>/</span><b>${_plibEsc(k)}</b>`:`<b>${_plibEsc(g)}</b>`}`:'<b>All categories</b>'}</nav><label class="plib-by">Split by ${_plibSelect('by','Split by',_PLIB_FACETS.slice(3).map(x=>[x,_plibFacet(x)]),by)}</label>
      <span class="plib-mute">${_plibWords(A.length,'product')}, ${g||!D.stock?sum(A)===null?'pieces not known':_plibWords(sum(A),'piece')+' in Shopify':_plibWords(M.total,'piece')+' in Shopify'}</span></div>
    ${A.length?`<div class="plib-web">${boxes.join('')}${!g&&M.loose?`<section class="plib-box"><h2>Not matched to a product</h2><p class="plib-mute">Shopify counts ${_plibWords(M.loose,'piece')} on items whose code is not in this list. They are in the total above.</p></section>`:''}</div>`:'<p class="plib-empty">There is nothing here.</p>'}
    <p class="plib-mute plib-say">Press a number to see its products. Pieces are what Shopify can sell${D.stock?', counted on '+new Date(D.stock.day).toLocaleDateString('en-GB',{day:'numeric',month:'long',timeZone:'UTC'}):''}. They include pieces put up early for overselling, so this is not shelf stock. ${by==='season'||_PLIB_TAGS[by][1]>1?'A product can be in several columns, so they can add up to more than the total.':''}</p>`;
}
function _plibMissing(M,k){
  if(k==='vendor')k='work';   // the name it had in older links
  const c0=_PLIB_CHECKS.find(c=>c[0]===k),L=_plibMiss(M,k),fromPO=M.items.filter(i=>i.miss.includes('fab')&&i.po.fab).length;
  const tiles=(imp,h)=>`<h2 class="plib-th">${h}</h2><nav class="plib-tiles${imp?'':' less'}" aria-label="${h}">${_PLIB_CHECKS.filter(c=>c[2]===imp).map(([c,l])=>{const n=M.items.filter(i=>i.miss.includes(c)).length,unknown=M.items.length>0&&M.items.every(i=>i.ok[c]===null);return`<a href="${_plibHref('missing',...c===k?[]:[c])}"${c===k?' aria-current="true"':''}><b>${unknown?'Not known':_plibNum(n)}</b><span>${l}</span></a>`;}).join('')}</nav>`;
  return`${tiles(1,'Important')}${tiles(0,'Less important')}${_plibFillBad()}${c0?_plibFillLinks(M,k):''}
    <p class="plib-mute plib-say">${_plibWords(L.length,'product')} ${c0?`without ${c0[6]}`:`with something missing, ${_plibNum(L.filter(i=>i.need).length)} of them with something important. Those come first`}${_plibD.sold?', best sellers first':''}. Retired products and old jeans are left out.${(!k||k==='fab')&&fromPO?` ${_plibWords(fromPO,'fabric type')} can come from the last PO once one of you approves it.`:''}</p>${L.length?_plibCards(L):''}`;
}

/* ── painting: only what changed on the page is replaced, so the search box, the focus and the scroll stay ── */
// A page made of data-p parts (the product page) keeps every part that is the same, so a tick does not reload its pictures.
function _plibPut(id,html){
  const el=document.getElementById(id);if(!el||el._h===html)return;
  const sc=el.querySelector('#plib-fp'),top=sc?sc.scrollTop:0,f=document.activeElement,keep=f&&f.id&&el.contains(f)?f.id:'',at=keep&&/^(text|search)$/.test(f.type)?[f.selectionStart,f.selectionEnd]:null;
  const old=[...el.querySelectorAll('[data-p]')],t=old.length?document.createElement('template'):null;
  if(t)t.innerHTML=html;
  const now=t?[...t.content.querySelectorAll('[data-p]')]:[],same=now.length&&now.length===old.length&&now.every((n,i)=>n.dataset.p===old[i].dataset.p);
  if(same)now.forEach((n,i)=>{if(n.outerHTML!==old[i].outerHTML)old[i].replaceWith(n);});else el.innerHTML=html;
  el._h=html;
  if(top){const p=el.querySelector('#plib-fp');if(p)p.scrollTop=top;}
  if(keep){const n=document.getElementById(keep);if(n&&n!==document.activeElement){n.focus({preventScroll:true});if(at)n.setSelectionRange(...at);}}
}
function _plibStatus(){
  const D=_plibD||{P:{}},bad=Object.keys(_PLIB_PARTS).filter(k=>D.P[k]&&D.P[k].err),at=Math.max(0,...Object.values(D.P).map(p=>p.at||0));
  _plibPut('plib-st',`<button id="plib-re" data-k="refresh" aria-busy="${!!_plibRun}">${_plibRun?'Checking':'Refresh'}</button>${plibCanEdit()?`<button id="plib-sn" data-k="shopnow" aria-busy="${_plibShopRun}">${_plibShopRun?'Reading Shopify':'Read Shopify now'}</button>`:''}<span class="plib-mute">${at?'Checked '+_plibWhen(at):''}${D.shopAt?'. Shopify copy '+_plibWhen(D.shopAt):''}</span>`);
  _plibPut('plib-err',bad.length?`<p class="plib-note bad" role="alert"><b>Could not load ${bad.map(k=>_PLIB_PARTS[k]).join(', ')}.</b> ${bad.some(k=>D[k])?'The last saved copy is shown where there is one.':'Those details say "Not known" below.'} <button data-k="retry">Try again</button></p>`:'');
}
function _plibPaint(){
  if(currentPage!=='library'||!plibCanSee()||!document.getElementById('plib'))return;
  const {tab,a}=_plib.r,D=_plibD,edit=plibCanEdit();
  _plibStatus();
  const one=edit&&(tab==='p'||tab==='new');document.getElementById('plib').dataset.v=one?'one':tab==='fill'?'fill':'';   // one product, and one detail at a time, fill the window and nothing scrolls away
  _plibPut('plib-bk',one?`<a class="btn2" href="${_plibEsc(_plib.back)}">&larr; ${(_PLIB_TABS[_plibParse(_plib.back).tab]||['Fill one by one'])[0]}</a>`:'');
  const T=Object.entries(_PLIB_TABS).filter(([k])=>edit||k==='trims').map(([k,[l]])=>[k,l,k==='products'?_plibLink(_plib.f):'#library/'+k]);
  _plibPut('plib-tabs',T.map(([k,l,h])=>`<a href="${_plibEsc(h)}"${k===tab||tab==='p'&&k===(edit?'products':'trims')?' aria-current="page"':''}>${l}</a>`).join(''));
  _plibPut('plib-go',`<select id="plib-gos" aria-label="Part of the Product Library">${tab==='p'?'<option value="">One product</option>':''}${T.map(([k,l,h])=>`<option value="${_plibEsc(h)}"${k===tab?' selected':''}>${l}</option>`).join('')}</select>`);   // on a phone, in place of the row of links
  _plibBar();
  if(!D||(!D.art&&!D.shop)){_plibPut('plib-body',_plibRun||!D?gvSkeleton(6):'<p class="plib-empty">No products could be loaded.</p>');return;}
  const M=_plibModel();
  _plibPut('plib-body',tab==='p'?edit?_plibProduct(M,...a):D.trims&&_pltKitWant()?_pltKitPlace():_plibTrimPage(M,...a):tab==='fill'?_plibFill(M,a[0]):_PLIB_TABS[tab][1](M,...a));
  if(typeof _pltKitSync==='function')_pltKitSync();
}
const _PLIB_TABS={products:['Products',_plibProducts],new:['New product',(M,t)=>_plibProduct(M,'new',t)],approve:['To approve',(...a)=>_plibApprove(...a)],missing:['Missing details',_plibMissing],web:['Web of products',_plibWeb],trims:['Trims',(...a)=>_plibTrimsTab(...a)],
  seasons:['Seasons',()=>_plibSeasonsTab()],tags:['Tags',(M,k)=>_plibTagsTab(M,k)],time:['Making time',M=>_plibTime(M)],changes:['Changes',M=>_plibChanges(M)]};
function plibRenderPage(m){
  if(!plibCanSee()){m.innerHTML='<div class="empty">The Product Library is for Afnan, Ammar and Mustafa for now, and for Raees to look after the trims.</div>';return;}
  if(!document.getElementById('plib')){
    m.innerHTML=`<div id="plib"><header class="plib-head"><div id="plib-bk"></div><h1>Product Library</h1><input type="search" id="plib-q" placeholder="${plibCanEdit()?'Name, code, colour, fabric or barcode':'Name, code or barcode'}" aria-label="Search products" autocomplete="off"><div id="plib-st"></div><div id="plib-go"></div><nav id="plib-tabs" aria-label="Product Library"></nav></header><div id="plib-err"></div><div id="plib-body"></div>${_PLIB_BAR}</div>`;
    const el=document.getElementById('plib'),q=document.getElementById('plib-q');
    q.value=_plibQ();
    q.addEventListener('input',()=>{const f=_plib.f,R=_plib.r,tr=R.tab==='trims'||!plibCanEdit();let h;
      if(tr){h=_plibTrimLink(R.tab==='trims'?R.a[0]:'',q.value,R.show);if(R.tab==='trims')R.q=q.value;}else{f.q=q.value;h=_plibLink(f);}
      _plib.n=_PLIB_PAGE;if(R.tab===(tr?'trims':'products')){history.replaceState(null,'',h);_plib.h=h;_plibPaint();}else{delete _plib.y[h];location.hash=h;}});
    q.addEventListener('keydown',e=>{if(e.key==='Enter')_plibEnter(q);});
    el.addEventListener('click',_plibClick);
    _plibEditOn(el);
    el.addEventListener('change',e=>{
      const t=e.target,d=t.dataset;
      if(t.id==='plib-gos'){if(t.value){delete _plib.y[t.value];location.hash=t.value;}}
      else if(d.fk)_plibToggle(d.fk,d.fv);
      else if(d.f==='show')_plibFilter({q:_plib.f.q,show:t.value,t:_plib.f.t});
      else if(d.f==='by')location.hash=location.hash.split('?')[0]+(t.value==='season'?'':'?by='+t.value);
      else if(d.f)_plibToggle(d.f,t.value,true);
      else if(d.keep){try{localStorage.setItem('groovy-plib-'+d.keep,t.checked?'1':'0');}catch(x){/* this device cannot keep it */}_plibPaint();}
    });
  }
  _plibPaint();_plibLoad();_plibTrimLook();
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
  if(l&&l.dataset.pt&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey){e.preventDefault();_plibPtGo(l.dataset.pt);return;}
  if(l){delete _plib.y[l.hash];return;}   // a followed link starts at the top; Back returns to the old place
  const b=e.target.closest('[data-k]'),k=b&&b.dataset.k;
  if(!k)return;
  if(k==='more')_plib.n+=_PLIB_PAGE;
  else if(k==='panel')_plib.fo=!document.getElementById('plib-fp');
  else if(k==='fold')_plib.fx[b.dataset.v]=b.getAttribute('aria-expanded')!=='true';
  else if(k==='un'){const [x,...v]=b.dataset.v.split('|');_plibToggle(x,v.join('|'));return;}
  else if(k==='clear'||k==='unq'||k==='unshow'){const f=_plib.f;_plibFilter(k==='clear'?_plibNoF():{q:k==='unq'?'':f.q,show:k==='unshow'?'use':f.show,t:f.t});document.getElementById('plib-q').value=_plib.f.q;return;}
  else if(k==='refresh'||k==='retry'){if(_plib.r.tab==='trims'||!plibCanEdit())_plibNeedItems(true);_plibLoad(k==='retry'?'failed':'all');return;}
  else{_plibDo(k,b.dataset.v,b);return;}
  _plibPaint();
}

/* ── links ── */
function _plibParse(h){
  const m=/^#library(?:\/([^?]*))?(?:\?(.*))?$/.exec(h||'');if(!m)return null;
  let a;try{a=(m[1]||'').split('/').filter(Boolean).map(decodeURIComponent);}catch(e){a=[];}
  const tab=a.shift();
  if(tab==='p'&&a[0])return{tab,a:[a[0].startsWith('shopify-')?a[0]:a[0].toUpperCase(),a[1]]};
  if(!plibCanEdit()||tab==='trims'){
    const p=new URLSearchParams(tab==='trims'&&m[2]||'');
    return{tab:'trims',a:tab==='trims'?a:[],q:(p.get('q')||'').slice(0,80),show:['no','size'].includes(p.get('show'))?p.get('show'):''};
  }
  if(tab==='fill')return _PLIB_FILL.includes(a[0])?{tab,a}:{tab:'missing',a:[]};
  return tab&&tab!=='products'&&Object.keys(_PLIB_TABS).includes(tab)?{tab,a,by:new URLSearchParams(m[2]||'').get('by')||''}:{tab:'products',a:[],f:_plibFrom(m[2])};
}
// The products of a list, in its order: "Next product" follows it.
function _plibListed(r){
  const M=_plibModel(),L=r.tab==='missing'?_plibMiss(M,r.a[0]):r.tab==='approve'?_plibToApprove(M):r.tab==='products'?_plibFind(M).L:_plibMiss(M);return L.map(i=>i.id);
}
const _plibMiss=(M,k)=>_plibBest(M.items.filter(i=>i.miss.length&&(!k||i.miss.includes(k)))).sort((a,b)=>k?0:!a.need-!b.need);
const _plibQ=()=>_plib.r.tab==='trims'?_plib.r.q||'':_plib.f.q;   // what the search box says
function _plibOpen(r){   // what the address says is now on screen
  const was=_plib.r;
  if(r.tab==='p'&&was.tab!=='p'&&was.tab!=='new'&&_plib.h){_plib.back=_plib.h;_plib.list=_plibD&&_plibD.art?_plibListed(was):null;}   // where Back and "Next product" go
  if(r.tab==='fill'&&was.tab!=='p'&&was.tab!=='fill')_plib.q=null;   // coming back from a product goes on where it was
  _plib.r=r;_plib.h=location.hash;if(r.f)_plib.f=r.f;
  _plib.one.forEach(c=>{if(c!==r.a[0]&&!_plibDrafts()[c])_plib.one.delete(c);});   // the choice belongs to one product and its unsaved changes
  const q=document.getElementById('plib-q');if(q&&q.value!==_plibQ())q.value=_plibQ();
}
function _plibGo(){   // the address changed, or the app has just started on one of our links
  const r=_plibParse(location.hash);
  if(!r){if(currentPage==='library'&&!location.hash)window.showPage(_plib.from);return;}
  if(!plibCanSee())return;
  if(currentPage==='library')_plib.y[_plib.h]=[window.scrollY,_plib.n];
  const old=_plib.y[location.hash]||[0,_PLIB_PAGE];
  if(window.innerWidth<1200)_plib.fo=null;   // Back never lands on an open filter panel on a phone
  _plibOpen(r);_plib.n=old[1];
  if(currentPage!=='library')window.showPage('library');else{_plibPaint();_plibLoad();_plibTrimLook();}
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
      _plibOpen(_plibParse(location.hash));history.scrollRestoration='manual';
    }
    const left=was==='library'&&id!=='library'&&!!_plibParse(location.hash),at=location.hash;
    if(left)history.pushState(null,'',base);   // first: Production Ops and Inventory write their own address over the one they find
    const out=show.apply(this,arguments);
    if(was==='library'&&currentPage!=='library')history.scrollRestoration='auto';else if(left)history.replaceState(null,'',at);
    return out;
  };
  window.addEventListener('hashchange',_plibGo);
  const start=window.startApp;
  if(typeof start==='function')window.startApp=async function(){const out=await start.apply(this,arguments);if(_plibParse(location.hash))_plibGo();return out;};
})();

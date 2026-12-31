/* po-work-core.js: the rules of New PO, where POs are planned and made (the form, js/po-new.js; the suggestions, js/po-suggest.js). Pure: no page, no Firebase, no session.
   Apart from the screen on purpose: when it moves to another framework these rules move unchanged. On the page it is a plain script; in node: require('./js/po-work-core.js').
   The rules of the form have the prefix pon; the shared ones and those of the suggestions have pow. docs/claude/po-flow.md, "New PO". */
const _powLib=typeof module!=='undefined'&&module.exports?Object.assign({},require('./por-core.js'),require('./po-flow.js')):null;   // node: the two rule files it stands on. On the page they are loaded already
const _powStage=p=>(_powLib?_powLib.porStageOf:porStageOf)(p),_powMs=x=>(_powLib?_powLib.porMs:porMs)(x),_powFlow=p=>(_powLib?_powLib.poFlowState:poFlowState)(p,{passes:[]}).state;
const PON_SZ=['XS','S','M','L','XL','2XL'];                                 // the sizes the cutting screen accepts
const PON_WORK=[['printing','Printing','Asghar Printing'],['embroidery','Embroidery','Nisa Embroidery'],['sublimation','Sublimation','Aqib Sublimation'],['dye','Garment dye','Febknit']];   // key, name, usual vendor
const PON_JOBS=['printing','embroidery','sublimation'];                     // the vendor jobs between cutting and stitching, in their usual order
const PON_TEST=[70,100,150];                                                // the first PO of a product is a test run
const PON_CAP=PON_TEST[PON_TEST.length-1];
const PON_NOTE=600,PON_NOTE_LINES=12;                                      // a note this long still prints at a size the floor can read (js/print-engine.js, 'po-draft')
const PON_BIG=1000;                                                         // more pieces than this are asked about once
const POW_LAYER=8;                                                          // the most pieces, all sizes together, in ONE layer of fabric
const _POW_STD={XS:1,S:1,M:2,L:2,XL:1,'2XL':1};                              // the ratio when nothing is known: 1:2:2:1 for S to XL
const PON_PRIO={urgent:'Urgent',high:'High',normal:'Normal'},PON_REASON={restock:'Restock',new_drop:'New drop'};
const PON_NEXT=[['New PO'],['Cutting bundles'],['Vendor jobs',...PON_JOBS],['Rebundle and check',...PON_JOBS],['Stitching'],['Garment dye labels','dye'],['QC'],['Warehouse']];

/* ── the cutting ratio: pieces of each size in one layer x layers = pieces ── */
const _powAll=r=>Object.values(r).reduce((a,b)=>a+b,0);
const _powMade=(ratio,layers)=>{const sizes=Object.fromEntries(Object.entries(ratio).map(([z,n])=>[z,n*layers]));return{ratio,layers,sizes,total:_powAll(sizes)};};
/* From wanted pieces to a ratio and layers. want: {size: pieces}. o.max: pieces in one layer; o.cap: the most pieces, 0 = no limit; o.near: how much of the total a smaller ratio may be further off.
   Every wanted size gets at least 1 in a layer. All ratios are tried: the smallest difference from what is wanted, added up over the sizes, wins, and among near ties the smallest ratio.
   Gives {ratio, layers, sizes, total, off} (off: that difference), or null when nothing is wanted or it cannot be laid. */
function powLay(want,o){
  o=o||{};const z=PON_SZ.filter(k=>want&&want[k]>0),max=o.max||POW_LAYER,cap=o.cap||0,all=z.reduce((n,k)=>n+want[k],0),t=z.map(k=>want[k]*(cap&&all>cap?cap/all:1));
  if(!z.length||z.length>max||cap&&cap<z.length)return null;
  const out=[],go=(r,left)=>{
    if(r.length<z.length){for(let n=1;n<=left-(z.length-r.length-1);n++)go([...r,n],left-n);return;}
    const sum=max-left,most=cap?Math.floor(cap/sum):Infinity;if(!most)return;
    [...new Set(r.flatMap((n,i)=>[Math.floor(t[i]/n),Math.ceil(t[i]/n)]).map(l=>Math.min(most,Math.max(1,l))))].forEach(l=>out.push({r,l,sum,off:r.reduce((a,n,i)=>a+Math.abs(n*l-t[i]),0)}));
  };go([],max);
  const best=Math.min(...out.map(x=>x.off)),w=out.filter(x=>x.off<=best+(o.near==null?.02:o.near)*t.reduce((a,b)=>a+b,0)+1e-9).sort((a,b)=>a.sum-b.sum||a.off-b.off||a.l-b.l)[0],m=_powMade(Object.fromEntries(z.map((k,i)=>[k,w.r[i]])),w.l);
  return Object.assign(m,{off:Math.round(z.reduce((n,k)=>n+Math.abs(m.sizes[k]-want[k]),0))});
}
/* The layers nearest to a total. A total inside the cap never goes over it. */
const powLayers=(ratio,total,cap)=>{const s=_powAll(ratio),n=Math.max(1,Math.round(total/s));return cap&&total<=cap?Math.max(1,Math.min(n,Math.floor(cap/s))):n;};
const powRatioText=r=>PON_SZ.filter(z=>_ponNum(r[z])).map(z=>_ponNum(r[z])).join(':');
/* A number of pieces with no sizes: by the sizes of the last PO, else the standard ratio over the sizes of the product. on: those sizes. */
function powSplit(total,on,last,cap){
  const w=on.map(z=>_ponNum(last&&last.sizes&&last.sizes[z])),s=w.reduce((a,b)=>a+b,0);if(!on.length||!(total>0))return null;
  if(s){const want=Object.fromEntries(on.map((z,i)=>[z,total*w[i]/s]).filter(x=>x[1]));return Object.assign(powLay(want,{cap}),{want,from:'last'});}
  const r=Object.fromEntries(on.map(z=>[z,_POW_STD[z]]));return Object.assign(_powMade(r,powLayers(r,total,cap)),{want:null,from:'std'});
}
/* What the plan wants of one product, laid in a ratio: the pieces that are shown everywhere. it: an item of the plan. F: the product (ponFacts), or null.
   A size that was empty all month has no pace; the plan's estimate for it is counted in, and named in est. raw: the pieces before they were laid. */
function powFit(it,F,cap){
  if(!it||!(it.make>0))return null;
  const on=F&&F.sizes?F.sizes.on:PON_SZ,z=it.sizes.filter(x=>!x.off&&on.includes(x.z)),est=z.filter(x=>x.estMake>0).map(x=>x.z),want=Object.fromEntries(z.map(x=>[x.z,(x.make||0)+(x.estMake||0)]).filter(x=>x[1]>0));
  const known=z.some(x=>x.make>0),f=known?Object.assign(powLay(want,{cap}),{want,from:'plan'}):powSplit(it.make,on,F&&F.last,cap);
  return f&&Object.assign(f,{est:known?est:[],raw:Math.round(known?_powAll(want):it.make)});
}
/* The same, as every list of suggestions shows it: New PO and Inventory Intel (js/stock-plan.js). A first PO stops at PON_CAP. null: not made here, ignored, or nothing to make. */
const powFitOf=(it,F)=>it.made&&!it.ignored?powFit(it,F,F&&F.first?PON_CAP:0):null;
/* When whole layers are more than 10% away from what is wanted, added up over the sizes: the sizes that are furthest off, in numbers. A PO that stops at its most pieces is compared with its share of them. */
function powFitOff(f){
  if(!f.want)return'';
  const all=_powAll(f.want),k=f.total<all*.9?f.total/all:1,l=PON_SZ.filter(z=>f.want[z]>0).map(z=>[z,f.sizes[z],Math.round(f.want[z]*k)]).filter(x=>x[1]!==x[2]).sort((a,b)=>Math.abs(b[1]-b[2])-Math.abs(a[1]-a[2])),off=l.reduce((n,x)=>n+Math.abs(x[1]-x[2]),0);
  return off>all*k*.1?`Not exact, because of the ${POW_LAYER} in a layer: ${l.slice(0,3).map(x=>`${x[0]} ${x[1]} instead of ${x[2]}`).join(', ')}`:'';
}
const powFitSay=f=>[`${powRatioText(f.ratio)}, ${f.layers} ${f.layers===1?'layer':'layers'}`,f.raw!==f.total?`Counted: ${f.raw}`:'',f.est.length?`${f.est.join(' and ')} ${f.est.length>1?'are estimates':'is an estimate'}`:'',powFitOff(f),f.from==='std'?'Standard ratio, check it':f.from==='last'?'Sizes as on the last PO':''].filter(Boolean);

/* ── the form: what is typed, checked and written ── */
const _ponNum=v=>/^\d+$/.test(String(v==null?'':v).trim())?Number(v):0;     // a box holds digits only; anything else is not a number
const _ponSum=z=>PON_SZ.reduce((n,k)=>n+_ponNum(z&&z[k]),0);
const _ponNew=()=>'pon-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
function ponBlank(id){   // one form. tryId is made when the form starts: it says which PO came from it, also when the answer was lost
  return{v:1,tryId:id||_ponNew(),tried:[],code:'',last:'',name:'',type:'production',reason:'restock',over:'',ratio:{},layers:'',total:'',typed:'',sizes:{},loose:false,moved:'',big:0,prio:'normal',was:'',fab:'',colour:'',fab2:'',colour2:'',roll:'',work:{},order:[],none:false,due:'',notes:'',
    fin:'',pics:[],chart:'',mades:null,seas:null,only:{},go:{},hand:false,app:null,base:null,news:[],keep:null,
    sug:null,from:null,edit:'',ver:0,dirty:false,on:false,
    before:null,made:false,clash:null,okay:[],owe:[]};
  // sizes and total: the pieces, always ratio x layers. typed: the total as it was typed. loose: pieces of a draft from before the ratio, kept as they are. moved: what they were before they were fitted. big: a large total that was said yes to
  // fin: the finished colour, when the garment is dyed. pics, chart, mades, seas: pictures, size chart picture, sizes and seasons of the product, given here. only: {fab, col, work}: that one is for this PO and does not go to the library
  // base: the product in the library when it was picked (ponBase). news: what changed there since, in words. keep: the pieces as they were before sizes of the product were ticked (ponMades)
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
const _ponWhole=v=>/^\s*\d*\s*$/.test(String(v==null?'':v));
const _ponStrs=o=>Object.fromEntries(PON_SZ.filter(z=>_ponNum(o[z])).map(z=>[z,String(_ponNum(o[z]))])),_ponNums=o=>Object.fromEntries(PON_SZ.filter(z=>_ponNum(o[z])).map(z=>[z,_ponNum(o[z])]));
function ponCount(S){   // the pieces, from the ratio and the layers
  const n=_ponNum(S.layers);S.sizes=_ponStrs(Object.fromEntries(PON_SZ.map(z=>[z,_ponNum(S.ratio[z])*n])));S.total=String(_ponSum(S.sizes)||'');return S;
}
const ponLay=(S,f)=>f?ponCount(Object.assign(S,{ratio:_ponStrs(f.ratio),layers:String(f.layers),typed:'',loose:false})):S;
const _ponPieces=z=>PON_SZ.filter(k=>_ponNum(z[k])).map(k=>k+' '+_ponNum(z[k])).join(', ')+`, ${_ponSum(z)} pieces`;
function ponRefit(S,want,cap){   // pieces that were not laid yet become a ratio, and it is said when a number moved
  const was=_ponPieces(S.sizes),f=powLay(want||_ponNums(S.sizes),{cap});if(!f)return S;
  ponLay(S,f);S.moved=_ponPieces(S.sizes)===was?'':`Fitted to whole layers. It was ${was}.`;return S;
}
/* Pieces without layers: a PO or a form from before the ratio. Pieces that can be laid exactly are; a saved draft keeps the others until somebody changes them, a form that was not saved is fitted now. */
function ponLoose(S){
  const f=powLay(_ponNums(S.sizes),{near:0});if(!f)return Object.assign(S,{sizes:{},total:''});
  if(!f.off)return ponLay(S,f);
  if(!S.edit)return ponRefit(S);
  return Object.assign(S,{loose:true,ratio:{},layers:'',total:String(_ponSum(S.sizes))});
}
/* A total was typed (or a test run pressed): it sets the layers to the nearest. */
function ponTotal(S,n,F){
  const cap=ponCapped(S,F)&&n<=PON_CAP?PON_CAP:0,t=_ponSum(S.sizes),r=_ponNums(S.ratio);
  if(S.loose)ponRefit(S,Object.fromEntries(Object.entries(_ponNums(S.sizes)).map(([z,x])=>[z,x*n/t])),cap);
  else{
    let q=r;
    if(!S.hand||!_powAll(r)){
      let A=S.app;if(!A||![A.out,A.ratio].some(x=>_ponStr(x)===_ponStr(_ponStrs(r))))A={ratio:_ponStrs(r),total:t};   // the ratio the app made, and the pieces it was made for
      const base=_powAll(r)?_ponNums(A.ratio):{},on=F?F.sizes.on:PON_SZ;
      q=_powAll(base)?base:(powSplit(n,on,F&&F.last,cap)||{}).ratio||{};
      if(_ponKnown(S,F)&&n>A.total&&n>=STK.minPO)q=_ponShare(q,on);
      S.app=Object.assign(A,{ratio:_powAll(base)?A.ratio:_ponStrs(q),out:_ponStrs(q)});
    }
    if(_powAll(q))ponCount(Object.assign(S,{ratio:_ponStrs(q),layers:String(powLayers(q,n,cap))}));
  }
  S.typed=String(n);return S;
}
/* A bigger total than the app sized for: every size the product is made in gets at least 1 in a layer, taken from the biggest when the table is full. */
function _ponShare(ratio,on,keep){
  const q=Object.assign({},ratio);(keep?[keep]:on).forEach(z=>{if(!q[z])q[z]=1;});
  while(_powAll(q)>POW_LAYER){const z=Object.keys(q).filter(k=>k!==keep&&q[k]>1).sort((a,b)=>q[b]-q[a])[0];if(!z)break;q[z]--;}
  return q;
}
const _ponKnown=(S,F)=>!!F&&S.type!=='sample'&&(!!S.mades||F.sizes.known);
/* The sizes the product is made in that this PO has none of. Said beside the pieces. */
const ponNoSize=(S,F)=>_ponKnown(S,F)&&!S.loose&&_ponNum(S.total)?F.sizes.on.filter(z=>!_ponNum(S.sizes[z])):[];
function ponAdd(S,z,F){   // one tap: 1 of it in a layer, at the same total. The ratio is then the person's
  const q=_ponShare(_ponNums(S.ratio),[],z),n=_ponNum(S.typed)||_ponNum(S.total),cap=ponCapped(S,F)&&n<=PON_CAP?PON_CAP:0;
  ponCount(Object.assign(S,{ratio:_ponStrs(q),layers:String(powLayers(q,n,cap)),hand:true,app:null,moved:''}));S.typed=_ponNum(S.total)===n?'':String(n);return S;
}
/* The sizes of the product are chosen here (mades). The wanted pieces are laid again over them, in the ratio they had; a size that is new gets its standard share. What was there before
   the first tick is kept, so a size taken off and put back changes nothing. A number that was typed since is the new wish. */
const _ponSig=S=>JSON.stringify([_ponStrs(S.ratio),S.layers,S.typed]);
function ponMades(S,F,mades){
  if(S.loose)return Object.assign(S,{mades});
  if(!S.keep||S.keep.sig!==_ponSig(S))S.keep={on:F.sizes.on,ratio:_ponStrs(S.ratio),layers:S.layers,typed:S.typed,total:_ponNum(S.typed)||_ponNum(S.total)};
  const K=S.keep,on=ponSizesOf(mades).on,cap=ponCapped(S,F)&&K.total<=PON_CAP?PON_CAP:0,w=_ponNums(Object.fromEntries(on.map(z=>[z,K.on.includes(z)?K.ratio[z]:_powAll(_ponNums(K.ratio))?_POW_STD[z]:0]))),n=_powAll(w);
  S.mades=mades;
  if(_ponStr(_ponStrs(w))===_ponStr(K.ratio))ponCount(Object.assign(S,{ratio:K.ratio,layers:K.layers,typed:K.typed}));
  else if(!K.total)ponCount(Object.assign(S,{ratio:_ponStrs(w),layers:K.layers,typed:''}));
  else{
    const f=!n?powSplit(K.total,on,F.last,cap):n>POW_LAYER?powLay(Object.fromEntries(Object.entries(w).map(([z,x])=>[z,K.total*x/n])),{cap}):_powMade(w,powLayers(w,K.total,cap));
    if(f)ponLay(S,f);else ponCount(Object.assign(S,{ratio:{},layers:'',typed:''}));
    if(f&&_ponNum(S.total)!==K.total)S.typed=String(K.total);
  }
  K.sig=_ponSig(S);K.say=_ponNum(S.total)?`The sizes changed, so the pieces are laid again: ${_ponPieces(S.sizes)}.`:'';return S;
}
/* The line under the pieces: what became of a typed total, and of pieces that were moved. */
function ponSaid(S){
  const n=_ponWhole(S.typed)?_ponNum(S.typed):0,l=_ponNum(S.layers);
  return[S.loose?'These pieces were saved before there was a ratio. They stay as they are until you change the ratio, the layers or the total.':'',S.moved,S.keep&&S.keep.sig===_ponSig(S)?S.keep.say:'',n&&l&&n!==_ponNum(S.total)?`${n} at ${powRatioText(S.ratio)} is ${l} ${l===1?'layer':'layers'}, ${S.total} pieces.`:''].filter(Boolean).join(' ');
}
/* A total that looks like a slip: asked once, or null. sug: the pieces the app suggests, 0 when it does not. */
function ponBig(S,sug){
  const t=_ponNum(S.total);if(S.big===t||!(t>PON_BIG||sug&&t>3*sug))return null;
  return[`${t.toLocaleString('en-US')} pieces. Is that right?`,sug&&t>3*sug?`The app suggests ${sug}. This is more than 3 times that.`:`This is more than ${PON_BIG.toLocaleString('en-US')} pieces on one PO.`,'Yes, it is right'];
}
const powSample=p=>!!p&&p.poType==='sample';                               // a sample is never the first or last PO of its product, and never on order
/* The extra work of a saved PO: {printing:true}. null when the PO does not say (older than its job copies). They have no sublimation, so that is read from the PO's work. */
const ponWorkOf=p=>p&&p.jobCopies?Object.fromEntries(Object.entries({printing:p.jobCopies.printing,embroidery:p.jobCopies.embroidery,sublimation:p.work&&p.work.sublimation,dye:p.jobCopies.washing}).filter(x=>x[1]).map(([k])=>[k,true])):null;
/* The vendor jobs of the form in the order the pieces travel: [{kind, vendor}]. S.order: the order chosen here, S.own.jobs: what a draft was saved with. A draft keeps its vendors. */
function ponJobs(S,F){
  const own=S.edit&&S.own&&S.code===S.editCode&&S.own.jobs||[],w=F&&F.raw&&F.raw.work||{};
  return[...new Set([...S.order||[],...PON_JOBS])].filter(k=>S.work[k]).map(kind=>({kind,vendor:(own.find(j=>j.kind===kind)||w[kind]||{}).vendor||PON_WORK.find(x=>x[0]===kind)[2]}));
}
/* Who dyes the garment, kept on the PO (vgpJobs): as the library says, else the usual one. A PO that was dyed already keeps what it has, also when that is nothing. */
function ponDyer(S,F){
  const own=S.edit&&S.own&&S.code===S.editCode&&S.own.work&&S.own.work.dye?S.own:null,w=F&&F.raw&&F.raw.work||{};
  return own?own.dyeVendor||'':(w.dye||{}).vendor||PON_WORK.find(x=>x[0]==='dye')[2];
}
const _ponWorkText=(jobs,w)=>[...jobs.map(j=>j.kind),...PON_WORK.map(x=>x[0])].filter((k,i,l)=>w&&w[k]&&l.indexOf(k)===i).map(k=>PON_WORK.find(x=>x[0]===k)[1]);
/* What the form needs to know about one product. it: a row of the library's list. o: {pos: the POs were read, now, not: the PO that is being changed}. */
function ponFacts(it,o){   // raw: what is saved in the library, null when the product is not in it. miss: what is still missing there, of the details that this form can ask
  const a=it.a||{},all=it.mine.filter(p=>(p.fbKey||p.id)!==o.not),mine=all.filter(p=>!powSample(p)),old=p=>p.flow!==2,done=p=>_powStage(p)==='completed'||p.poStatus==='complete';
  const seen=p=>Math.max(0,...[p.ts,p.createdAt,p.editedAt,p.releasedAt,p.cutAt,...Object.values(p.stages||{}).map(s=>s&&s.doneAt)].map(x=>_powMs(x)||0));
  const from=mine[0],has=ponWorkOf(from),unsure=!!(from&&from.embellishment&&from.embellishment.required)&&!(has&&PON_JOBS.some(k=>has[k]));
  const w=it.work||(unsure?null:has);
  const imgs=[...(a.images||[]),it.img].filter((u,i,l)=>/^https:\/\//.test(u||'')&&l.indexOf(u)===i),c=a.sizeChart;
  return{raw:it.gone?null:a,made:it.made,miss:(it.miss||[]).filter(PON_ASKS),id:it.id||it.code,po:it.po,code:it.code,name:it.name,colour:it.colour||it.name.split('|')[1]&&it.name.split('|')[1].trim()||'',imgs,retired:it.ret,fabs:a.fabricTypes||[],fab:(a.fabricTypes||[])[0]||it.po.fab||'',
    sizes:ponSizesOf(it.made),work:w,workFrom:it.work?'library':w?from.id:'',chart:c&&((c.rows||[]).length||c.img)?{img:c.img||'',rows:(c.rows||[]).filter(r=>r.m||Object.keys(r.v||{}).length)}:null,
    trims:it.ok.trims,first:o.pos?!mine.length:null,last:from||null,
    others:(it.others||[]).filter(p=>(p.fbKey||p.id)!==o.not&&!done(p)&&(!old(p)||o.now-seen(p)<30*864e5)),   // under this code with another name: shown, never counted
    open:mine.filter(p=>!old(p)&&!done(p)),samples:all.filter(p=>powSample(p)&&!done(p)),oldies:mine.filter(p=>old(p)&&!done(p)&&o.now-seen(p)<30*864e5)};
}
const PON_ASKS=k=>k!=='tags'&&k!=='bars';                                    // the gaps of the library (plibGaps) that belong to a PO; tags and barcodes do not
/* The product as the form has it now: its own details, with what was given here. gaps: plibGaps of exactly that, or [] (js/po-new.js). */
function ponWith(S,F){
  if(!F)return F;
  const n=((F.raw||{}).images||[]).length,imgs=[...F.imgs.slice(0,n),...S.pics,...F.imgs.slice(n)],c=F.chart;
  return Object.assign({},F,{bare:!F.imgs.length,imgs,sizes:S.mades?ponSizesOf(S.mades):F.sizes,chart:S.chart?{img:S.chart,rows:c?c.rows:[]}:c});
}
const _ponKey=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,''),_ponNil=v=>v==null||v===''||Array.isArray(v)&&!v.length;
/* The product as the library had it when it was picked, and what the form filled in from it. A value that somebody changes there later is never written over with what was only filled in. */
const _PON_RAW=['fabricTypes','colour','work','sizes','sizeChart','seasons'];
const _ponTicked=w=>Object.fromEntries(PON_WORK.filter(([k])=>w&&w[k]).map(([k])=>[k,true]));
const ponBase=F=>F&&F.raw?JSON.parse(JSON.stringify({code:F.code,raw:Object.fromEntries(_PON_RAW.map(k=>[k,F.raw[k]==null?null:F.raw[k]])),fab:F.fab,col:F.colour,work:_ponTicked(F.work),none:!!F.work&&!Object.keys(_ponTicked(F.work)).length,seen:{}})):null;
/* The library was read again. What nobody touched here follows it; what was typed stays. Both are said (S.news). A draft keeps its own details and says nothing. */
function ponSync(S,F){
  const N=ponBase(F),B=S.base;if(!N)return S;
  if(!B||B.code!==N.code){S.base=N;return S;}
  const own=!!(S.edit&&S.own&&S.code===S.editCode),dye=!!S.work.dye,col=dye?'fin':'colour',words=w=>_ponWorkText([],w).join(', ')||'none',same=(a,b)=>_ponStr(a)===_ponStr(b);
  const mine={fabricTypes:S.fab!==B.fab,colour:S[col]!==B.col,work:!same(_ponTicked(S.work),B.work)||S.none!==B.none,sizes:!!S.mades,sizeChart:!!S.chart,seasons:!!S.seas},name={fabricTypes:'fabric type',colour:'colour',work:'extra work',sizes:'sizes'};
  const say=k=>k==='fabricTypes'?N.fab:k==='colour'?N.col:k==='work'?words(N.work):(N.raw.sizes||[]).join(', '),moved=[],kept=[];
  _PON_RAW.filter(k=>!same(N.raw[k],B.raw[k])).forEach(k=>{
    if(own||mine[k]){   // the old value stays the base: the save then finds that it was changed, and theirs stays
      if(!own&&name[k]&&!same(B.seen[k],N.raw[k])&&!same(say(k),k==='fabricTypes'?S.fab:k==='colour'?S[col]:k==='work'?words(S.work):(S.mades||[]).join(', ')))kept.push(`${name[k]} is ${say(k)||'empty'} there now, and this PO keeps yours`);
      B.seen[k]=N.raw[k];return;
    }
    const was=k==='fabricTypes'?B.fab:k==='colour'?B.col:k==='work'?words(B.work):(B.raw.sizes||[]).join(', ');
    if(k==='fabricTypes')S.fab=B.fab=N.fab;
    else if(k==='colour'){B.col=N.col;S[col]=N.col;if(!dye)S.fin=N.col;}
    else if(k==='work'){B.work=N.work;B.none=N.none;Object.assign(S,{work:Object.assign({},N.work),none:N.none});ponDyed(S,dye);}
    B.raw[k]=N.raw[k];if(name[k]&&was!==say(k))moved.push(`${name[k]} is ${say(k)||'empty'} now, it was ${was||'empty'}`);
  });
  const l=[...moved,...kept];if(l.length)S.news=[...S.news,`The Product Library changed after you picked this product: ${l.join('; ')}.`];
  return S;
}
function ponDyed(S,was){   // garment dye was ticked or taken off: the colour that was there is the finished one
  if(!was===!S.work.dye)return;
  if(S.work.dye){if(!S.fin.trim())S.fin=S.colour;if(S.colour===S.fin)S.colour='';}else if(!S.colour.trim())S.colour=S.fin;
}
/* What this PO has for the Product Library: [{k, f: the field, old: what was there when the product was picked, nw, change, go}], only what is new or different. A detail that is missing
   there is filled, unless "Only for this PO" is ticked (S.only). A value that would CHANGE stays in this PO unless "Change in library" was chosen for exactly that value (S.go).
   On a change of a draft only what was changed here counts. A sample gives a picture when there was none, and nothing else. */
function ponAsks(S,F){
  const raw=F&&F.raw,out=[],own=S.edit&&S.own&&S.code===S.editCode?S.own:null;if(!raw)return out;
  const B=S.base&&S.base.code===F.code?S.base.raw:raw,is=t=>(t(B)||t(raw)),put=(k,f,v)=>{
    if((_ponNil(raw[f])?'':_ponStr(raw[f]))===_ponStr(v))return;
    const old=(f==='images'?raw:B)[f],had=f==='sizes'&&_ponNil(old)?F.made||[]:old,change=f!=='images'&&!_ponNil(had);
    out.push({k,f,old:old==null?null:old,had,nw:v,change,go:change?(S.go||{})[k]===_ponStr(v):f==='images'||!S.only[k]});
  };
  if(S.pics.length&&(S.type!=='sample'||F.bare))put('pics','images',[...raw.images||[],...S.pics]);
  if(S.type==='sample')return out;
  const fab=S.fab.trim(),dye=!!S.work.dye,col=(dye?S.fin:S.colour).trim(),keys=PON_WORK.map(w=>w[0]).filter(k=>S.work[k]),w=B.work;
  if(fab&&!(own&&own.fabric===fab)&&!is(r=>(r.fabricTypes||[]).some(x=>_ponKey(x)===_ponKey(fab))))put('fab','fabricTypes',[fab,...(B.fabricTypes||[]).slice(1)]);
  if(col&&!(own&&(dye?own.finished:own.colour)===col)&&!is(r=>_ponKey(r.colour)===_ponKey(col)))put('col','colour',col);
  if(S.mades&&S.mades.length&&S.mades.join()!==(F.made||[]).join())put('sizes','sizes',S.mades);
  if((S.none||keys.length)&&!(own&&keys.join()===PON_WORK.map(x=>x[0]).filter(k=>own.work[k]).join())&&!is(r=>r.work&&Object.keys(r.work).sort().join()===[...keys].sort().join()&&keys.every(k=>r.work[k].vendor)))put('work','work',Object.fromEntries(keys.map(k=>[k,w&&w[k]&&w[k].vendor?w[k]:{vendor:PON_WORK.find(x=>x[0]===k)[2]}])));
  if(S.chart)put('chart','sizeChart',{img:S.chart,rows:B.sizeChart&&B.sizeChart.rows||[]});
  if(S.seas&&S.seas.length)put('seas','seasons',S.seas);
  return out;
}
/* What goes: {field: [old, new]}, the shape _plibWrite takes. */
const ponLib=(S,F)=>Object.fromEntries(ponAsks(S,F).filter(q=>q.go).map(q=>[q.f,[q.old,q.nw]]));
function ponSayLib(S,k,yes,F){   // the two-way choice of one value
  const q=ponAsks(S,F).find(x=>x.k===k&&x.change),go=Object.assign({},S.go);if(yes&&q)go[k]=_ponStr(q.nw);else delete go[k];S.go=go;return S;
}
/* Where a filled detail comes from, in a few words. k: fab, col or work. */
function ponFrom(S,F,k){
  if(!F||S.edit&&S.code===S.editCode)return'';
  const keys=x=>PON_WORK.map(w=>w[0]).filter(y=>x&&x[y]).join(),typed='Typed now',src=(yes,lib,from)=>!yes?typed:lib?'From the library':from?`From ${from}. Check it`:typed;
  if(k==='fab')return S.fab.trim()?src(_ponKey(S.fab)===_ponKey(F.fab)||F.fabs.some(x=>_ponKey(x)===_ponKey(S.fab)),F.fabs.length,F.po&&F.po.id):'';
  if(k==='col'){const c=(S.work.dye?S.fin:S.colour).trim();return c?src(_ponKey(c)===_ponKey(F.colour),!!F.colour,''):'';}
  return S.none||keys(S.work)?src(F.work&&keys(F.work)===keys(S.work),F.workFrom==='library',F.workFrom):'';
}
const ponTold=S=>!!(S.notes.trim()||S.due||S.over||S.pics.length||S.chart||S.seas);                         // typed for this product only: another product empties it
function ponPick(S,F){   // a product was chosen: its details come in, what was typed for an earlier product goes out
  if(S.last&&S.last!==F.code){Object.assign(S,{total:'',typed:'',sizes:{},ratio:{},layers:'',loose:false,moved:'',big:0,notes:'',due:'',fab2:'',colour2:'',pics:[],chart:'',mades:null,seas:null,only:{},go:{},hand:false,app:null,keep:null});ponSet(S,'over','');}
  Object.assign(S,{code:F.code,last:F.code,name:F.name,fab:F.fab,colour:F.colour,fin:F.colour,work:{},none:false,reason:F.first?'new_drop':'restock',sug:null,from:null,order:(F.last&&F.last.jobs||[]).map(j=>j.kind),base:ponBase(F),news:[]});
  if(F.work){PON_WORK.forEach(([k])=>{if(F.work[k])S.work[k]=true;});S.none=!Object.keys(S.work).length;}
  if(S.work.dye)S.colour='';                                                 // F.colour is the finished colour; the fabric had another one before it was dyed
  return S;
}
/* The product of a draft that left the library (or a library that did not load): as the PO itself has it. own: ponFromPO. pos: the other POs with this code. */
function ponOwnItem(S,pos){
  const w=S.own;return{gone:true,code:S.code,name:w.name,a:{images:[w.imgFront,w.imgBack],fabricTypes:[w.fabric].filter(Boolean),sizeChart:w.sizeChart},mine:pos,img:'',ret:false,colour:w.colour,po:{},made:w.sizes,work:w.work,ok:{trims:null}};
}
/* A draft keeps the name, pictures and size chart it was made with, and every size that is on it. */
function ponKept(S,F){
  if(!F||!S.edit||!S.own||S.code!==S.editCode)return F;
  const w=S.own,on=PON_SZ.filter(z=>F.sizes.on.includes(z)||w.sizes.includes(z));
  return Object.assign({},F,{name:w.name,colour:w.finished||F.colour,imgs:[w.imgFront||F.imgs[0]||'',w.imgBack||S.pics[0]||''],chart:S.chart?F.chart:w.sizeChart||F.chart,sizes:Object.assign({},F.sizes,{on})});
}
const ponCapped=(S,F)=>S.type==='production'&&(S.reason==='new_drop'||!!F&&F.first!==false);   // first is null while the PO list is not here: it can be a first PO
/* What is still wrong: [place, words, box to go to]. The first one is where the person is taken. */
function ponCheck(S,F,today){   // today: the day in Pakistan, YYYY-MM-DD
  const out=[],add=(...x)=>out.push(x),t=_ponNum(S.total),lay=_ponSum(S.ratio),wr=PON_SZ.find(z=>!_ponWhole(S.ratio[z])),whole='Whole numbers only, no points or minus.';
  if(!F)add('prod','Pick a product from the list.','prod');
  const own=S.edit&&S.code===S.editCode;                                     // a draft keeps the details it was made with
  if(F&&!own){
    if(F.retired)add('prod','This product is retired. Pick it again to bring it back.','prod');
    if(!F.imgs.length)add('pic','Add a picture. The floor needs it on the sheet.','pic');
    if(S.type!=='sample'&&(F.gaps||[]).some(g=>g.imp&&g.k==='sizes'))add('sizes','Choose the sizes this product is made in.','sizes');
  }
  if(F&&!F.sizes.on.length)add('qty',`This product comes only in ${F.sizes.other.join(', ')}. The cutting screen takes XS to 2XL, so it cannot be on a PO.`,'prod');
  else if(wr)add('qty',whole,'r-'+wr);
  else if(!_ponWhole(S.layers))add('qty',whole,'layers');
  else if(!_ponWhole(S.typed))add('qty',whole,'total');
  else if(lay>POW_LAYER)add('qty',`${lay} pieces in one layer. ${POW_LAYER} is the most the cutting table takes: make a size smaller.`,'ratio');
  else if(!S.loose&&!lay)add('qty','Put a quantity: the total, or how many of each size are in one layer.','total');
  else if(!t)add('qty','Put a quantity: the layers or the total.','layers');
  else if(t!==_ponSum(S.sizes))add('qty','The pieces of the sizes do not add up to the total. Enter the total again.','total');
  else if(F&&PON_SZ.some(z=>_ponNum(S.sizes[z])&&!F.sizes.on.includes(z)))add('qty',`Size ${PON_SZ.filter(z=>_ponNum(S.sizes[z])&&!F.sizes.on.includes(z)).join(', ')} is not made for this product.`,'ratio');
  else if(ponCapped(S,F)&&t>PON_CAP)add('qty',F&&F.first===null&&S.reason!=='new_drop'?`The PO list is not loaded, so it is not known if this is the first PO of the product. Until it is, ${PON_CAP} is the most.`:S.reason==='new_drop'?`A new drop stops at ${PON_CAP}. Lower the total.`:`The first PO of a product stops at ${PON_CAP}. Lower the total.`,'total');
  if(S.type==='production'&&S.over!=='yes'&&S.over!=='no')add('over','Choose Yes or No.','over');
  if(!S.fab.trim())add('fab','Choose the fabric type.','fab');
  if(!S.colour.trim())add('col',S.work.dye?'Enter the colour of the fabric before dyeing.':'Enter the fabric colour.','col');
  if(S.work.dye&&!own&&!S.fin.trim())add('fin','Enter the colour after dyeing.','fin');
  if(!S.fab2.trim()!==!S.colour2.trim())add('two',S.fab2.trim()?'Enter the colour of the second fabric.':'Enter the second fabric, or empty its colour.',S.fab2.trim()?'colour2':'fab2');
  if(!S.none&&!PON_WORK.some(([k])=>S.work[k]))add('work','Tick the extra work, or "None".','work');
  if(today&&S.due&&S.due<today)add('due','The due date is in the past. Choose a later day, or empty it.','due');
  const n=ponNoteBad(S);if(n)add('notes',n,'notes');
  return out;
}
const ponNoteLen=S=>[S.notes.trim().length,S.notes.trim().split('\n').length];
function ponNoteBad(S){   // a note that a draft already has is never a reason to stop another change
  const [n,l]=ponNoteLen(S);return S.own&&S.own.notes===S.notes.trim()?'':n>PON_NOTE?`The note is ${n} characters. The sheet has room for ${PON_NOTE}: make it shorter.`:l>PON_NOTE_LINES?`The note has ${l} lines. The sheet has room for ${PON_NOTE_LINES}.`:'';
}
const ponRest=S=>`${S.edit?`Unfinished change of ${S.edit}`:'Unfinished PO'}: ${S.name||S.code||'no product yet'}, ${_ponNum(S.total)||_ponSum(S.sizes)||'no'} pieces.`;   // what waits, above the list
/* Warnings: they are said and stop nothing. */
function ponWarn(F){
  const w=[];if(!F)return w;
  F.open.forEach(p=>w.push([`${p.id} is already open: ${_ponWord(p)}, ${_ponNum(p.qty)} pieces.`,p.fbKey||p.id]));
  (F.samples||[]).forEach(p=>w.push([`${p.id} is an open sample: ${_ponWord(p)}, ${_ponNum(p.qty)} pieces.`,p.fbKey||p.id]));
  F.others.forEach(p=>w.push([`${p.id} is under this code with another name: ${p.name||'no name'}. It is ${_ponWord(p)}, ${_ponNum(p.qty)} pieces, and it is not counted here.`,p.fbKey||p.id]));
  if(F.first===null)w.push([`The PO list is not loaded, so earlier POs are not known. The most you can save is ${PON_CAP}.`,'','pos']);
  return w;
}
const _ponWord=p=>{const s=p.flow===2?_powFlow(p):'';return s==='draft'?'a draft':s==='in_progress'?'cutting has started':'in production';};
/* The fields this form writes, on a new PO and on a change. Everything about the product is a copy: a later change in the library does not reach the PO. */
function ponFields(S,F,x){
  const sizes=Object.fromEntries(PON_SZ.map(z=>[z,_ponNum(S.sizes[z])])),smp=S.type==='sample',w=Object.fromEntries(PON_WORK.map(([k])=>[k,S.work[k]===true]));
  return Object.assign({name:F.name,code:F.code,qty:_ponNum(S.total),sizes,ratio:S.loose?S.own.ratio:PON_SZ.map(z=>_ponNum(S.ratio[z])).join(':'),fabric:S.fab.trim(),colour:S.colour.trim(),finishedColour:w.dye?S.fin.trim():'',
    fabric2:S.fab2.trim()?{type:S.fab2.trim(),colour:S.colour2.trim()}:null,imgFront:F.imgs[0]||'',imgBack:F.imgs[1]||'',
    jobCopies:{embroidery:w.embroidery,printing:w.printing,washing:w.dye},embellishment:x&&x.emb||{required:false},work:w,jobs:ponJobs(S,F),dyeVendor:w.dye?ponDyer(S,F):'',notes:S.notes.trim().slice(0,2000),
    poType:S.type,reason:smp?'':S.reason,oversell:!smp&&S.over==='yes',priority:smp||S.over==='yes'?'urgent':S.prio,dueDate:S.due||'',sampleRoll:smp?S.roll.trim().slice(0,120):'',
    sizeChart:F.chart?{img:F.chart.img||'',rows:F.chart.rows.map(r=>({m:r.m,v:Object.fromEntries(Object.entries(r.v||{}).filter(([z])=>PON_SZ.includes(z)))}))}:null,
    suggestion:smp||S.reason!=='restock'?null:x&&x.sug||S.sug||null},S.loose?{}:{layers:_ponNum(S.layers)});
}
/* The embellishment part of a PO, in the shape the printing jobs read (js/embellishments.js): needed when a vendor job is ticked. Garment dye alone is not.
   The system makes one job for a PO: the print, else the first of the others (jobs: ponJobs); js/embellishments.js says on it which other jobs the PO needs. */
function ponEmb(jobs,F,r,rate){
  if(!jobs.length)return{required:false};
  const has=k=>jobs.some(j=>j.kind===k),only=has('printing')?'':jobs[0].kind,o=Object.assign({required:true,recipeId:null,articleCode:F.code,articleName:F.name,recipeStatus:'missing',recipeRequiredBefore:'pp_approval'},only?{processType:only}:{});   // without it the job would start as a rubber print
  if(!r)return Object.assign(o,{rateMasterPreview:rate?{complexityTier:rate.complexityTier,ratePerPiece:rate.ratePerPiece}:null});
  Object.assign(o,{recipeId:r._id,articleName:r.articleName||F.name,recipeStatus:'draft'});
  const p=r.printing||{},t=p.processTypes||[],fits=!only||t.includes(only);   // the rate of a print is not the rate of an embroidery
  return r.status!=='locked'?o:Object.assign(o,{recipeStatus:'locked',processType:only||t.find(x=>!['embroidery','sublimation'].includes(x)||has(x))||'',complexityTier:fits&&p.complexityTier||1,ratePerPiece:fits&&p.ratePerPiece||0});
}
/* What is saved: a copy from the moment of the press. Only what the save itself notes (the numbers it tried, the PO before the change) goes into the form. */
const ponFrozen=S=>{const Z=JSON.parse(JSON.stringify(S));['tried','before'].forEach(k=>Object.defineProperty(Z,k,{get:()=>S[k],set:v=>{S[k]=v;}}));return Z;};
const _ponStr=v=>v==null||v===''?'':JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x);
const ponSame=(po,f)=>Object.keys(f).every(k=>k==='suggestion'||k==='embellishment'||_ponStr(po[k])===_ponStr(f[k]));
const ponOwns=po=>!!po&&po.flow===2&&po.sheetVersion>0;                    // made by this form
// Made by the form before it (no sheetVersion) and still to be cut, in part or in whole: the same sheet is drawn for it (js/po-new.js ponSheetNow), and nothing is written to it.
const ponOldToCut=po=>!!po&&po.flow===2&&!(po.sheetVersion>0)&&['draft','in_progress'].includes(poeStageOf(po));
const ponDraft=po=>ponOwns(po)&&po.poStatus==='reserved'&&!po.currentStage&&!po.cutEntry&&!po.entryStartedAt&&!po.cutAt;
const PON_STARTED='Cutting has started, so the quantity is fixed.',PON_OTHER='Someone else changed this PO first. Nothing was saved.';
function ponFromPO(po){   // a draft PO back in the form
  const s=ponBlank(),f2=po.fabric2||{};
  Object.assign(s,{code:po.code,last:po.code,editCode:po.code,name:po.name,type:po.poType==='sample'?'sample':'production',reason:po.reason||'restock',over:po.poType==='sample'?'':po.oversell?'yes':'no',total:String(po.qty),
    sizes:Object.fromEntries(PON_SZ.filter(z=>po.sizes&&po.sizes[z]).map(z=>[z,String(po.sizes[z])])),prio:PON_PRIO[po.priority]?po.priority:'normal',was:po.oversell||po.poType==='sample'?'normal':'',fab:po.fabric||'',colour:po.colour||'',fin:po.finishedColour||'',fab2:f2.type||'',colour2:f2.colour||'',roll:po.sampleRoll||'',
    work:Object.fromEntries(PON_WORK.filter(([k])=>po.work&&po.work[k]).map(([k])=>[k,true])),order:(po.jobs||[]).map(j=>j.kind),hand:true,none:!PON_WORK.some(([k])=>po.work&&po.work[k]),due:po.dueDate||'',notes:po.notes||'',sug:po.suggestion||null,edit:po.fbKey||po.id,ver:po.sheetVersion,
    own:{name:po.name,imgFront:po.imgFront||'',imgBack:po.imgBack||'',sizeChart:po.sizeChart||null,fabric:po.fabric||'',colour:po.colour||'',finished:po.finishedColour||'',ratio:po.ratio||'',notes:(po.notes||'').trim(),jobs:po.jobs||[],dyeVendor:po.dyeVendor||'',work:Object.fromEntries(PON_WORK.filter(([k])=>po.work&&po.work[k]).map(([k])=>[k,true])),sizes:PON_SZ.filter(z=>po.sizes&&po.sizes[z])}});
  const r=String(po.ratio||'').split(':').map(_ponNum),laid=po.layers>0&&r.length===PON_SZ.length&&PON_SZ.every((z,i)=>r[i]*po.layers===_ponNum(po.sizes&&po.sizes[z]));
  return laid?ponLay(s,{ratio:Object.fromEntries(PON_SZ.map((z,i)=>[z,r[i]])),layers:po.layers}):ponLoose(s);
}
/* What the form keeps of a PO, so that a change whose answer was lost, or a notice that did not go out, can still be told. */
const ponSlim=po=>({id:po.id,name:po.name,code:po.code,qty:po.qty,sizes:po.sizes,ratio:po.ratio||'',layers:po.layers||0,fabric:po.fabric,colour:po.colour,finishedColour:po.finishedColour||'',fabric2:po.fabric2||null,priority:po.priority,dueDate:po.dueDate||'',poType:po.poType,reason:po.reason||'',sampleRoll:po.sampleRoll||'',oversell:!!po.oversell,work:po.work,jobs:po.jobs||null,imgBack:po.imgBack||'',sizeChart:po.sizeChart||null,notes:po.notes||'',sheetVersion:po.sheetVersion});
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
const _ponRatioOf=po=>{const r=String(po.ratio||'').split(':');return r.length===PON_SZ.length?r.filter(n=>_ponNum(n)).join(':'):po.ratio||'';},_ponTwo=po=>po.fabric2&&po.fabric2.type?[po.fabric2.type,po.fabric2.colour].filter(Boolean).join(', '):'';
function ponChanges(was,f){   // in words, for the people who are told and for the log
  const out=[],w=(x,jobs)=>_ponWorkText(jobs||[],x).join(', ').toLowerCase()||'none';
  if(was.code!==f.code)out.push(`product ${was.code} to ${f.code}`);
  if(was.qty!==f.qty)out.push(`quantity ${was.qty} to ${f.qty}`);
  if(was.layers&&f.layers){   // ratio and layers say every size; without them the sizes are named
    if(was.ratio!==f.ratio)out.push(`in one layer ${_ponRatioOf(was)} to ${_ponRatioOf(f)}`);if(was.layers!==f.layers)out.push(`layers ${was.layers} to ${f.layers}`);
  }else PON_SZ.forEach(z=>{const a=_ponNum(was.sizes&&was.sizes[z]),b=f.sizes[z];if(a!==b)out.push(`${z} ${a} to ${b}`);});
  [['fabric','fabric'],['colour',f.finishedColour||was.finishedColour?'fabric colour':'colour'],['finishedColour','finished colour'],['priority','priority'],['dueDate','due date'],['poType','PO type'],['reason','reason'],['sampleRoll','fabric roll']].forEach(([k,n])=>{if((was[k]||'')!==(f[k]||''))out.push(`${n} ${was[k]||'empty'} to ${f[k]||'empty'}`);});
  if(!!was.oversell!==f.oversell)out.push(f.oversell?'now for overselling':'no longer for overselling');
  if(_ponStr(was.fabric2)!==_ponStr(f.fabric2))out.push(`second fabric ${_ponTwo(was)||'none'} to ${_ponTwo(f)||'none'}`);
  if(w(was.work)!==w(f.work))out.push(`extra work ${w(was.work,was.jobs)} to ${w(f.work,f.jobs)}`);else if(was.jobs&&w(was.work,was.jobs)!==w(f.work,f.jobs))out.push(`order of the jobs ${w(was.work,was.jobs)} to ${w(f.work,f.jobs)}`);
  if((was.notes||'')!==f.notes)out.push('notes');
  if(was.imgBack===''&&f.imgBack)out.push('back picture');if(was.sizeChart!==undefined&&_ponStr(was.sizeChart)!==_ponStr(f.sizeChart))out.push('size chart');
  return out;
}
/* The last PO in a few words. Days and the slowest step only when that PO is finished and its times are known. */
function ponRecipe(p){
  if(!p)return null;
  const w=_ponWorkText(p.jobs||[],ponWorkOf(p)).join(', ').toLowerCase(),st=p.stages||{};
  const at=[['the start',_powMs(p.releasedAt)],...[['cutting','Cutting'],['bundling','Bundling'],['stitching','Stitching'],['printing','Printing'],['washing','Garment dye'],['qc','QC']].map(([k,n])=>[n,_powMs(st[k]&&st[k].doneAt)])].filter(x=>x[1]);
  let days=null,slow=null;
  if(_powStage(p)==='completed'&&at.length>1&&at[0][0]==='the start'){
    at.sort((a,b)=>a[1]-b[1]);days=Math.max(1,Math.round((at[at.length-1][1]-at[0][1])/864e5));
    at.slice(1).forEach((x,i)=>{const d=(x[1]-at[i][1])/864e5;if(!slow||d>slow[1])slow=[x[0],d];});
  }
  return{id:p.id,qty:_ponNum(p.qty),sizes:p.sizes||{},fab:p.fabric||'',work:w,days,slow:slow&&slow[1]>=1?[slow[0],Math.round(slow[1])]:null,done:_powStage(p)==='completed'};
}
const _powDays=x=>Math.round(x)+(Math.round(x)===1?' day':' days');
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
function ponSell(R,code,F,cap){   // F: ponFacts, or null; cap: the most pieces the PO can have, 0 = no limit
  const open=F&&F.first!==null?F.open:null,NO='No selling numbers yet';
  if(R.st!=='ok')return{cls:'',head:R.wait?'Reading the selling numbers':NO,say:[R.why],again:!!R.again};
  const P=R.plan,k=P.by.has(code)?code:code.replace(/-[TB]$/,''),it=P.by.get(k),m=P.missing.find(x=>x.code===k),n=x=>x==null?'Not known':Math.round(x).toLocaleString('en-US'),pc=x=>x==null?'Not known':n(x)+(x===1?' piece':' pieces');
  if(!it||it.make==null)return{cls:'',head:NO,say:[powNoWhy(it&&it.why0||m&&m.why||'It is not in the stock list from Shopify',R.part)+'.',...m&&m.why==='No season yet'?['Set its season under "Product details".']:[]],link:!!m&&m.why==='No season yet'};
  const d=it.days,mk=it.making,z=it.sizes.filter(x=>!x.off),L=powLate(it),day=_powDays;
  const dr=(open||[]).filter(p=>_powFlow(p)==='draft'),fit=it.made&&!it.ignored?powFit(it,F,cap):null,v={cls:'green',head:'Nothing to make now',say:[],item:it,make:it.make,draft:dr[0]||null};
  if(!d.live)Object.assign(v,{cls:it.make>0?'amber':'green',head:'Out of season now',say:[`Its season starts in ${day(d.wait)}.`]});
  else if(L.level==='late')Object.assign(v,{cls:'red',head:L.head,say:[`New pieces need ${day(mk.days)}${L.out?'':', so it runs out first'}.`]});
  else if(it.make>0)Object.assign(v,{cls:'amber',head:'Make it soon',say:[`Every size lasts longer than the ${day(mk.days)} it takes to make.`]});
  if(it.estimate)v.say.push('The pace is an estimate from the same season last year.');
  v.dl=[['Selling',it.pace==null?'Not known':(Math.round(it.pace*10)/10).toFixed(1)+' a day'],['Stock',pc(it.stock)],['Already on order',it.p.pos===null?'Not known':it.onOrder>0?pc(it.onOrder):'None'],['Open drafts',!open?'Not known':dr.length?pc(dr.reduce((t,p)=>t+_ponNum(p.qty),0))+', not counted':'None'],['Making time',day(mk.days)+(mk.sure?'':', not sure')],
    ['Suggested',it.ignored?'Ignored in Inventory Intel':!it.made?'Not made here':fit?pc(fit.total):'None']];
  v.rows=z.map(x=>[x.z,x.q==null?'?':String(x.q),x.q!=null&&x.q<=0?'Out':x.lasts!=null?String(Math.round(x.lasts)):x.pace===0?'No sale':'?']);
  if(fit)v.use={qty:fit.total,date:P.today,fit,small:!it.isPO};
  return v;
}

/* ── the suggestions: the plan's "Make next", late ones first, small top-ups last ── */
const POW_LEVELS=['late','soon','ok','next'],POW_TRAIN=12,POW_PRIO={late:'high'};   // Urgent is for overselling and samples
const powSmall=r=>r.list==='small';                                         // a top-up under STK.minPO pieces: its own group, never late or soon
const _POW_LISTS=['now','small','next'];                                    // the lists of "Make next" that can become a PO here. Bought-in products (order) and quantities that were never counted (empty) cannot. The plan has already left out what is ignored, retired, not made here, or has nothing to make
/* P: the plan (stkPlanNow). fact(code) = {code, name, colour, img, open, oldies} of the library, or null; skip(code): true = never a PO (cap, retired, jeans).
   rows = to make, in order, with a rank; drafts = a draft was made already; none = nothing is counted. Quantities are the plan's own. The order inside a level is the plan's. */
function powSuggest(P,fact,skip){
  const rows=[],drafts=[],none=[],draftOf=F=>F?F.open.filter(p=>_powFlow(p)==='draft'):[];
  _POW_LISTS.forEach(list=>P.make[list].forEach(it=>{
    const F=fact(it.code),d=draftOf(F),r={code:it.code,list,it,F,late:powLate(it),fit:powFitOf(it,F)};
    if(d.length)drafts.push(Object.assign(r,{d}));else rows.push(r);
  }));
  const at=r=>powSmall(r)?POW_LEVELS.length:POW_LEVELS.indexOf(r.late.level),sort=l=>l.map((r,i)=>[r,i]).sort((a,b)=>at(a[0])-at(b[0])||a[1]-b[1]).map(x=>x[0]);
  P.missing.forEach(m=>{if(skip(m.code))return;const F=fact(m.code),d=draftOf(F),r={code:m.code,m,F};if(d.length)drafts.push(Object.assign(r,{d}));else none.push(r);});
  const out=sort(rows),n=k=>powShow({rows:out},k).length;out.forEach((r,i)=>{r.rank=i+1;});
  return{rows:out,drafts:[...sort(drafts.filter(r=>r.it)),...drafts.filter(r=>r.m)],none,noSeason:none.filter(r=>r.m.why==='No season yet').length,
    n:{all:out.length,late:n('late'),soon:n('soon'),ok:n('ok'),small:n('small'),draft:drafts.length,none:none.length},
    train:out.filter(r=>r.late.level==='late'&&r.list!=='next'&&!powSmall(r)).slice(0,POW_TRAIN)};   // a top-up too small for a PO does not ride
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
  return Object.assign(it&&it.make!=null?{code,F,it,late:powLate(it),fit:powFitOf(it,F)}:{code,F,m:{why:it&&it.why0||m&&m.why||'It is not in the stock list from Shopify'}},x);
}
function powPrefill(r,day){   // what the form opens with: the pieces only when they are suggested now
  const code=r.F?r.F.code:r.code;
  return r.rank&&r.fit?{code,qty:r.fit.total,sizes:r.fit.sizes,priority:!powSmall(r)&&POW_PRIO[r.late.level]||'normal',from:{rank:r.rank,date:day}}:{code};
}
/* Did a PO change? Everything of a PO that can move a product on the list. */
const powPoSig=l=>(l||[]).map(p=>[p.fbKey||p.id,p.code,p.name,p.flow,p.poStatus,p.currentStage,p.qty,p.cutAt?1:0,p.entryStartedAt?1:0,p.releasedAt?1:0,p.sheetVersion,p.poType].join()).join(';');
const powOld=(at,now)=>at!=null&&now-at>864e5;                              // stock numbers of more than 24 hours

if(typeof module!=='undefined'&&module.exports)module.exports={PON_SZ,PON_WORK,PON_JOBS,ponWorkOf,ponJobs,PON_TEST,PON_CAP,PON_PRIO,PON_REASON,PON_NEXT,PON_NOTE,PON_NOTE_LINES,PON_BIG,POW_LAYER,powLay,powLayers,powRatioText,powSplit,powFit,powFitOf,powFitOff,powFitSay,ponBlank,ponLocked,ponSet,ponSizesOf,ponCount,ponLay,ponRefit,ponLoose,ponTotal,ponSaid,ponBig,
  ponFacts,PON_ASKS,ponWith,ponLib,ponFrom,ponBase,ponSync,ponDyed,ponMades,ponFrozen,ponTold,ponPick,ponCapped,ponCheck,ponNoteLen,ponRest,ponWarn,
  ponFields,ponEmb,ponSame,ponOwns,ponOldToCut,ponDraft,PON_STARTED,PON_OTHER,ponFromPO,ponOwnItem,ponKept,ponSlim,ponPrinted,ponClash,ponMoved,ponUnseen,powSample,powSmall,ponChanges,ponRecipe,ponSell,POW_SOON,POW_LEVELS,POW_TRAIN,powLate,powSuggest,powShow,powNoWhy,powWhy,powRowOf,powPrefill,powPoSig,powOld};

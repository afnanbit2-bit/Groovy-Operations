/* stock-plan.js: the two sections "Make next" and "Sell off" inside Inventory Intel (loads after js/stock-plan-data.js).
   Counts nothing itself: every number comes from stkPlanNow() (js/stock-calc.js through js/stock-plan-data.js), and the pieces to make are laid by New PO's rule (stkpPcs). Reads only through others: the library's own refresh (_plibLoad) and the live POs (js/shopify.js, _siPoSync);
   the only write is the shared ignore list, through Inventory Intel's own writer. No cost, margin or profit anywhere: money here is the selling price.
   For the three who plan production only (stkpCan). Addresses: #inventory/make/<list>[/p/CODE], #inventory/sell/<list>[/p/CODE].
   Prefix: stkp. docs/claude/inventory-intel.md, "Make next and Sell off: the screens". */
const _STKP_LISTS={make:[['now','This season'],['next','Next season'],['small','Small top-ups'],['empty','Empty all month'],['order','Order from supplier']],
  sell:[['end','Left at season end'],['long','Over 6 months'],['rest','Resting'],['dead','No sale']]};
const _STKP_NAME={make:'Make next',sell:'Sell off'};
const _STKP_FIRST=40;                        // rows drawn before "Show all"
const _STKP_FULL_KEY='groovy-stkp-fullread';  // this device already did its one automatic full read of the stock history
// what is on screen. sub = the open list of each section; code = the open product; y = where each list was left
let _stkp={sec:'make',sub:{make:'now',sell:'end'},code:'',part:'',sort:{},all:{},y:{},slow:null,late:null,how:false,miss:false,old:false,act:false,asked:undefined,asking:false,fresh:false,fullTried:false,after:null,html:''};

function stkpCan(){try{return typeof plibCanEdit==='function'&&plibCanEdit();}catch(e){return false;}}   // the three of the Product library: they plan what is made

/* ── small helpers ── */
const _stkpN=n=>n==null?'Not known':Math.round(n).toLocaleString('en-US');
const _stkpWords=(n,one,many)=>_stkpN(n)+' '+(n===1?one:many);
const _stkpD1=x=>x==null?'Not known':(Math.round(x*10)/10).toFixed(1);
function _stkpRs(n){   // the selling price, never a cost. Hidden for the role that sees units only (it has no way in here; this is the second lock)
  if(n==null)return'Not known';
  if(_siMoneyHidden())return'Not shown';
  const a=Math.abs(n);return'Rs '+(a>=1e6?(n/1e6).toFixed(2)+'M':a>=1e4?Math.round(n/1e3)+'K':Math.round(n).toLocaleString('en-US'));
}
function _stkpDay(plan,n){const d=new Date(Date.parse(plan.today+'T00:00:00Z')+n*864e5);return d.getUTCDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()];}
const _stkpHref=(sec,sub,code)=>'#inventory/'+sec+(sub?'/'+sub:'')+(code?'/p/'+encodeURIComponent(code):'');
function stkpLibLink(path){return'href="#library'+(path?'/'+path:'')+'"';}   // the attributes of a link into the Product library
function _stkpImg(p){const u=String(p&&p.img||'');return/^https:\/\/[^\s"'<>]+$/.test(u)||/^[A-Za-z0-9_-][A-Za-z0-9_.\/-]*$/.test(u)&&u.indexOf('//')<0?u:'';}   // a stored address is never trusted: https or a plain path of this site
function _stkpPic(p,big){const u=_stkpImg(p);return`<span class="stkp-pic${big?' big':''}">${u?`<img src="${_siEsc(u)}" alt="" loading="lazy" decoding="async">`:''}</span>`;}
function _stkpScroller(){const m=typeof document!=='undefined'&&document.getElementById?document.getElementById('main-content'):null;return m&&m.classList&&m.classList.contains('si-takeover')?m:null;}
function _stkpY(set){
  const m=_stkpScroller();
  if(set==null)return m?m.scrollTop||0:typeof window!=='undefined'&&typeof window.scrollY==='number'?window.scrollY:0;
  try{if(m)m.scrollTop=set;else if(typeof window.scrollTo==='function')window.scrollTo(0,set);}catch(e){}
}
const _stkpSubs=sec=>_STKP_LISTS[sec]||_STKP_LISTS.make;
const _stkpSubOk=(sec,sub)=>_stkpSubs(sec).some(x=>x[0]===sub);
const _stkpListKey=()=>_stkp.sec+'/'+_stkp.sub[_stkp.sec];

/* ── where we are ── */
function stkpKey(){return _stkpListKey()+(_stkp.code?'/p/'+_stkp.code:'');}
/* An address was opened: "<list>" or "<list>/p/CODE". Sets what is on screen; the caller paints. */
function stkpRoute(sec,rest){
  if(!_STKP_LISTS[sec]||!stkpCan())return false;
  const a=String(rest||'').split('/'),sub=_stkpSubOk(sec,a[0])?a[0]:_stkp.sub[sec];
  let code='';if(a[1]==='p'&&a[2]){try{code=decodeURIComponent(a[2]).toUpperCase();}catch(e){code='';}}
  _stkpMove(sec,sub,code);return true;
}
function stkpHome(sec){if(_STKP_LISTS[sec])_stkpMove(sec,_stkp.sub[sec],'');}   // the rail item: the list, not the product that was open
function _stkpMove(sec,sub,code){
  const was=_stkp.code,wasKey=_stkpListKey(),key=sec+'/'+sub;
  if(!was&&_siSection===_stkp.sec)_stkp.y[wasKey]=_stkpY();                      // leaving a list: remember the place
  _stkp.sec=sec;_stkp.sub[sec]=sub;_stkp.code=code;
  if(code)_stkp.after={y:0,focus:'stkp-h'};                                     // a product opens at its top
  else if(was&&wasKey===key)_stkp.after={y:_stkp.y[key]||0,focus:'stkp-r-'+was,row:was};   // Back: the same place, on the row that was open
  else if(wasKey!==key)_stkp.after={y:0,focus:''};
}
function stkpEsc(){   // Escape on a product goes back to its list (Inventory Intel's key handler asks first)
  if(!_stkp.code||!_siPlanIs(_siSection))return false;
  _stkpGo(_stkpHref(_stkp.sec,_stkp.sub[_stkp.sec]));return true;
}
function _stkpGo(href){try{if(String(location.hash||'')!==href)location.hash=href;else stkpPaint();}catch(e){}}

/* ── what is known ── */
function _stkpAsk(){   // the library's copy on this device, once
  if(_stkp.asked!==undefined||_stkp.asking)return;
  _stkp.asking=true;
  const done=ok=>{_stkp.asked=!!ok;_stkp.asking=false;_siPlanRepaint();};
  let p;try{p=Promise.resolve(stkLibrary());}catch(e){p=Promise.resolve(false);}
  p.then(done,()=>done(false));
}
function _stkpFresh(){   // then the library's own refresh: _plibLoad decides what is due (at most every 5 minutes, everything every 12 hours). Only while a section is on screen
  if(_stkp.fresh||!_siLoadAlive()||!_plibRun&&Date.now()-_plibRan<_PLIB_CHECK_MS)return;
  const end=()=>{_stkp.fresh=false;_siPlanRepaint();};
  _stkp.fresh=true;_plibLoad().then(end,end);
}
const _stkpOpts=()=>({slow:_stkp.slow==null?undefined:_stkp.slow/100,late:_stkp.late==null?undefined:_stkp.late});
/* The state of the count: st = ask (the library copy is being looked for), load, nostock, nolib, hist (days in stock are being counted), histerr, few, ok.
   quiet = asked by the rail: it starts no read. */
function stkpState(quiet){
  if(_stkp.asked===undefined){_stkpAsk();return{st:'ask'};}
  if(!_siLoaded)return{st:'load'};
  if(!quiet)_stkpFresh();
  let plan=null;try{plan=stkPlanNow(_stkpOpts());}catch(e){console.warn('[stock plan]',e&&e.message);return{st:'broken'};}
  if(!plan)return{st:'nostock'};
  const s=plan.state;
  if(!s.library)return{st:'nolib',plan};
  if(s.history==='idle'||s.history==='loading'){if(!quiet&&s.history==='idle'&&typeof getDocs==='function')_siAxEnsureHistory();return{st:'hist',plan};}
  if(s.history!=='ok')return{st:'histerr',plan};
  if(!s.sizeDaysOk)return!quiet&&_stkpFullOnce(plan)?{st:'hist',plan}:{st:'few',plan};
  return{st:'ok',plan};
}
/* The device copy of the stock history is from before sizes were kept: ONE automatic full read, once per device. True when it was started now. */
function _stkpFullOnce(plan){
  let done=_stkp.fullTried;try{done=done||!!localStorage.getItem(_STKP_FULL_KEY);}catch(e){}
  if(done||typeof getDocs!=='function')return false;
  _stkp.fullTried=true;   // once in this visit; kept for the device only when the read succeeded
  const go=()=>_siAxEnsureHistory(true).then(()=>{if(_siHistState==='ok')try{localStorage.setItem(_STKP_FULL_KEY,plan.today);}catch(e){}});
  if(_siHistPromise)_siHistPromise.then(go);else go();
  return true;
}
/* The same count for the places outside these two sections: the Restock card and its bell row, Needs Attention, the SKU Table, an article's page.
   wait = the parts are still being read, or could not be: no number may be shown. ready = the lists may be read as THE answer: not when more than half of the products have no season.
   why = in words what is missing ('' = nothing). own = the reason lies on this device, not in the shop's data. link = where one of the three can mend it. */
function stkpBrief(quiet){
  const r=stkpState(quiet),p=r.plan,s=p&&p.state,out={st:r.st,plan:null,wait:true,ready:false,why:'',own:true,link:''},hist=s&&(s.history==='idle'||s.history==='loading');
  if(r.st==='ask'||r.st==='load'||r.st==='hist'||r.st==='nolib'&&hist)return Object.assign(out,{pending:true,why:'reading the stock history'});
  if(r.st==='broken')return Object.assign(out,{why:'the count could not be made'});
  if(r.st==='nostock')return Object.assign(out,{why:"today's stock count from Shopify is not here yet"});
  if(s.history!=='ok')return Object.assign(out,{why:'the stock history could not be read',link:'hist'});
  if(!s.sizeDaysOk)return Object.assign(out,{why:'the days in stock are not known yet',link:'make'});
  const no=p.T.noSeason,lib=r.st==='ok';
  return Object.assign(out,{plan:p,wait:false,ready:lib&&no*2<=p.T.all-p.T.ignored,own:!lib,link:no?'lib':'',
    why:!lib?'the product list is not on this device':no?`${_stkpWords(no,'product has','products have')} no season yet`:''});
}
/* What the shared count knows of one article: {b, it} planned, {b, no} without a season, or only {b}: not known, or not in the count. */
function stkpOf(code){
  const b=stkpBrief(true),p=b.plan,it=p&&p.by.get(code);
  return it?{b,it}:{b,no:p&&p.bare.get(code)||null};
}
/* The pieces to make of one item, for every screen: the count, laid in a cutting ratio by New PO's own rule (powFitOf, js/po-work-core.js) with New PO's own facts (_spoFact, js/po-suggest.js).
   n and sizes = the pieces; care = the careful count laid the same way, never above n; fit = the ratio and layers, or null; cap = the most pieces of a first PO, when that is what stopped it.
   Bought in: the count as it is, nobody cuts it. n null = not known, or never on a PO (ignored, retired, not made here). */
const _stkpLaid=new WeakMap();                // an item lives as long as its plan, and a change in the library or its POs makes a new plan
function stkpPcs(it){
  if(_stkpLaid.has(it))return _stkpLaid.get(it);
  const F=it.made&&it.make>0?_spoFact(it.code):null,fit=powFitOf(it,F),by=Object.fromEntries(it.sizes.filter(z=>z.make>0).map(z=>[z.z,z.make]));
  const low=fit&&it.care!=null?powFitOf(Object.assign({},it,{make:it.care,sizes:it.sizes.map(z=>Object.assign({},z,{make:z.care==null?(z.make||0)*it.care/it.make:z.care}))}),F):null;
  const r=fit?{n:fit.total,care:it.care==null?null:low?Math.min(low.total,fit.total):0,sizes:fit.sizes,fit,cap:F&&F.first&&fit.raw>PON_CAP?PON_CAP:0}
    :it.buy?{n:it.make,care:it.care,sizes:by,fit,cap:0}:{n:it.make==null||it.ignored||!it.made?null:0,care:null,sizes:{},fit,cap:0};
  _stkpLaid.set(it,r);return r;
}
/* The pieces to make of a list: in all, careful, at selling price, and those of products whose season nobody approved. */
function stkpSum(l){
  const t={n:l.length,pcs:0,care:0,value:0,sug:0,noPrice:0};
  l.forEach(it=>{const p=stkpPcs(it);t.pcs+=p.n||0;t.care+=p.care||0;if(it.price==null)t.noPrice++;else t.value+=(p.n||0)*it.price;if(!it.p.seasonOk)t.sug+=p.n||0;});
  return t;
}
const _stkpLayers=f=>`${powRatioText(f.ratio)}, ${_stkpWords(f.layers,'layer','layers')}`;
const stkpMakeSay=it=>{const p=stkpPcs(it);return p.fit?powFitSay(p.fit).join('. ')+'.'+(p.cap?` ${p.cap} at most, because it is its first PO.`:''):'';};   // how the pieces are laid, in New PO's words
const stkpMakeSizes=it=>{const z=stkpPcs(it).sizes;return Object.keys(z).map(k=>k+' '+_stkpN(z[k])).join(', ');};
const stkpOutText=x=>x.out.map(z=>z.z+(z.pace===null?' (all month)':'')).join(', ')+(x.out.length===1?' is':' are')+' empty, sells '+_stkpD1(x.pace)+' a day';
/* "Restock count not ready": what is missing, with the way to mend it for the three. Empty when nothing is missing. */
function stkpNotReady(b){
  if(b.pending)return _stkpNote('','Restock count: '+b.why+'.','stkp-brief');
  if(!b.why)return'';
  const own=typeof _plibOwner==='function'&&_plibOwner(),a=!stkpCan()||!b.link?'':b.link==='lib'?`<a ${stkpLibLink(own&&!b.own?'tags/load':'')}>${own&&!b.own?'Load seasons in the library':'Open the Product library'}</a>`:b.link==='make'?`<a href="${_stkpHref('make')}">Open Make next</a>`:'';
  const retry=b.link==='hist'?_stkpRetry('hist'):'';
  return b.ready?_stkpNote('',`${_siEsc(b.why)}, so ${b.plan.T.noSeason===1?'it is':'they are'} not counted. ${a}`,'stkp-brief'):_stkpNote('warn',`<b>Restock count not ready: ${_siEsc(b.why)}.</b> ${a}${retry}`,'stkp-brief');
}
/* The products that are empty and were selling, but have no season: an alert without a quantity. */
function stkpBlindHtml(plan,first){
  const l=plan.blind,n=first||l.length,can=stkpCan();if(!l.length)return'';
  const li=x=>`<li><b>${_siEsc(x.code||'No code')}</b> ${_siEsc(x.name)}<small>${_siEsc(stkpOutText(x))}${can&&x.code?`. <a ${stkpLibLink('p/'+encodeURIComponent(x.code))}>Set its season</a>`:''}</small></li>`,rest=l.slice(n);
  return`<div class="stkp-blind" id="stkp-blind"><h3>Empty and selling, season missing <span>${_stkpN(l.length)}</span></h3><p>No quantity until they have a season.</p><ul>${l.slice(0,n).map(li).join('')}</ul>${rest.length?`<details class="stkp-miss" id="stkp-blind-more"><summary id="stkp-blind-s">See ${_stkpN(rest.length)} more</summary><ul>${rest.map(li).join('')}</ul></details>`:''}</div>`;
}
function stkpNavCount(sec){   // the number on the rail: the first list of Make next; the two "left over" lists of Sell off. Nothing while it is not known
  if(!stkpCan()||!_siFullHist())return null;
  const b=stkpBrief(true),p=b.plan;if(!b.ready)return null;   // also not while most products have no season: a 0 would read as "nothing"
  return sec==='make'?p.make.now.length:p.sell.end.length+p.sell.long.length;
}

/* ── the lists ── */
function _stkpRows(plan,sec,sub){
  const base=(plan[sec]||{})[sub]||[],s=_stkp.sort[sec+'/'+sub]||'',pcs=i=>sec==='make'?(sub==='empty'?i.est:stkpPcs(i).n):(sub==='end'||sub==='long'?i.left:i.stock);
  let l=sub==='now'&&_stkp.part?base.filter(i=>(_stkp.part==='must')===!!i.days.must):base.slice();
  if(s==='pcs')l.sort((a,b)=>(pcs(b)||0)-(pcs(a)||0)||(a.code<b.code?-1:1));
  else if(s==='days')l.sort((a,b)=>_stkpSellDays(a)-_stkpSellDays(b)||(a.code<b.code?-1:1));
  return l;
}
const _stkpSellDays=i=>i.days.must?Math.max(0,i.days.run-i.making.days):9999;
function _stkpSizeClass(it,z){
  if(it.mode==='last')return it.lostDay>0&&z.q<=0?'out':'';
  if(it.mode!=='sizes'||z.q==null)return'';
  if(z.empty||z.q<=0&&z.pace>0)return'out';
  if(z.lasts!=null&&z.lasts<it.making.days)return'low';
  return z.left>0&&z.left>=z.q/2?'over':'';
}
const _STKP_SIZE_SAYS={out:'Empty, and it was selling',low:'Runs out before new pieces can arrive',over:'Half or more will be left over'};
function _stkpSizes(it){
  return`<span class="stkp-szs">${it.sizes.map(z=>{const c=_stkpSizeClass(it,z),q=z.q==null?'?':String(z.q);
    return`<span class="${c}" title="${_siEsc(z.z+': '+(z.q==null?'stock not known':q+' in stock')+(c?'. '+_STKP_SIZE_SAYS[c]:''))}"><b>${_siEsc(z.z)}</b>${_siEsc(q)}${c?`<i class="stkp-sr">, ${_siEsc(_STKP_SIZE_SAYS[c])}</i>`:''}</span>`;}).join('')}</span>`;
}
const _stkpLegend=()=>`<p class="stkp-legend">${['out','low','over'].map((c,i)=>`<span><span class="stkp-szs"><span class="${c}"><b>M</b>${[0,4,90][i]}</span></span>${_STKP_SIZE_SAYS[c]}</span>`).join('')}</p>`;
function _stkpChips(it,sec){
  const c=[],p=it.p;
  if(it.estimate)c.push(['','Estimate from last year']);
  const op=p.oldPos||[];if(op.length)c.push(['w',`Also ${_stkpWords(op.length,'old PO','old POs')}, ${_stkpWords(op.reduce((n,o)=>n+o.q,0),'piece','pieces')}, not counted`]);
  if(it.retHigh)c.push(['w',Math.round(p.rtd/p.ord*100)+'% came back']);
  if(!p.seasonOk)c.push(['w','Season suggested']);
  if(sec!=='sell'&&!it.making.sure&&!it.buy&&it.made)c.push(['',p.work?'Print and dye suggested':'Print and dye not known']);
  if(it.restOver>0)c.push(['w',_stkpN(it.restOver)+' more than all of last season']);
  return c.map(x=>`<span class="stkp-chip${x[0]?' '+x[0]:''}">${_siEsc(x[1])}</span>`).join('');
}
const _STKP_WHY_SKIP={make:{season:1,making:1,returns:1},sell:{season:1,making:1,returns:1,pace:1,left:1,end:1,new:1}};   // said by a chip or a number on the row
function _stkpWhy(it,sec){const l=it.why.filter(w=>!sec||!_STKP_WHY_SKIP[sec][w.k]).map(w=>w.t);return sec?l.slice(0,3):l;}
function _stkpCell(label,main,small,cls){return`<div class="stkp-c"><small>${label}</small><b${cls?` class="${cls}"`:''}>${main}</b>${small?`<small>${small}</small>`:''}</div>`;}
function _stkpCells(plan,it,sub){
  const d=it.days,C=_stkpCell,day=n=>_stkpDay(plan,n),out=[];
  const lost=()=>C('Losing a day, up to',it.lostDay==null?'Not known':it.lostDay>0?_stkpRs(it.lostDay):'0','',it.lostDay>0?'stkp-bad':'');
  const make=(l)=>{const p=stkpPcs(it);return C(l||'Make',p.n==null?'Not known':p.n?_stkpWords(p.n,'piece','pieces'):'None',[p.fit?_stkpLayers(p.fit):'',p.care!=null&&p.care<p.n?'careful '+_stkpN(p.care):''].filter(Boolean).join('<br>'));};
  const sell=()=>{const n=_stkpSellDays(it);return!d.live?C('Start by',day(it.startIn),'its season starts '+day(d.wait)):d.must?C('Days to sell',_stkpWords(n,'day','days'),'arrives '+day(it.making.days),n<14?'stkp-warn':''):C('Days to sell','Sells on','arrives '+day(it.making.days));};
  const po=()=>C('Open POs',it.p.pos===null?'Not known':it.onOrder>0?_stkpWords(it.onOrder,'piece','pieces'):'None',it.onOrder>0?_stkpPoSmall(it):'');
  const stock=()=>C('In stock',_stkpN(it.stock),it.retail==null?'':_stkpRs(it.retail)+' at selling price');
  const pace=()=>C('Sells a day',_stkpD1(it.pace),it.needPace!=null?'needs '+_stkpD1(it.needPace)+' to clear':'');
  const left=l=>C(l,_stkpN(it.left)+' of '+_stkpN(it.stock),it.leftValue==null?'':_stkpRs(it.leftValue)+' at selling price','stkp-warn');
  if(sub==='now'||sub==='small')out.push(lost(),make(),sell(),po());
  else if(sub==='next')out.push(stock(),make('Make for its season'),sell(),po());
  else if(sub==='order')out.push(lost(),make('Order'),sell(),po());
  else if(sub==='empty')out.push(make(),C('Estimate in it',it.est==null?'Not known':'about '+_stkpWords(it.est,'piece','pieces'),_siEsc(it.empty.map(z=>z.z+' '+(z.est==null?'not known':z.estMake)).join(', '))+(it.est>0&&!stkpPcs(it).n?'<br>no PO for it alone':'')),po());
  else if(sub==='end')out.push(left('Left when its season ends'),pace(),C('Sells again',d.again==null?'Not known':'from '+day(d.again),'keep, or discount'));
  else if(sub==='long')out.push(left('Beyond six months'),pace(),C('Lasts',it.pace>0?_stkpD1(it.stock/it.pace/30.4)+' months':'No sale','no end date'));
  else if(sub==='rest')out.push(stock(),C('Back in season',day(d.wait),_siEsc((it.p.seasons||[]).join(', '))));
  else out.push(stock(),C('Without a sale',it.idle==null?'Not known':_stkpWords(it.idle,'day','days'),'in season and in stock'),pace());
  return out;
}
function _stkpRow(plan,it,sec,sub){
  const cells=_stkpCells(plan,it,sub),chips=_stkpChips(it,sec),why=_stkpWhy(it,sec);
  return`<li class="stkp-row" style="--stkp-n:${cells.length}"><a class="stkp-pr" id="stkp-r-${_siEsc(it.id)}" href="${_siEsc(_stkpHref(sec,sub,it.id))}">${_stkpPic(it.p)}<span><b>${_siEsc(it.name)}</b><small>${_siEsc([it.code||'No code',it.sub].filter(Boolean).join(' · '))}</small></span></a>`
    +`<div class="stkp-sz">${_stkpSizes(it)}</div>${cells.join('')}`
    +`<p class="stkp-why">${chips}${why.length?_siEsc(why.join('. ')+'.'):''}</p></li>`;
}
/* ── open POs ── */
const _stkpLate=(it,age)=>it&&age>it.making.days?age-it.making.days:0;   // days past its normal making time
function _stkpPoSmall(it){const l=it.p.pos.filter(o=>!o.got&&_stkpLate(it,o.age)).length;return _stkpWords(it.p.pos.length,'PO','POs')+', taken off'+(l?`<span class="stkp-warn">, ${_stkpN(l)} late</span>`:'');}
function _stkpLive(){const l=_siPoLive();return`<p class="stkp-live${l.live?' on':''}" id="stkp-live"><i aria-hidden="true"></i>${_siEsc(l.text)}${l.down&&_siPoState==='ok'?' '+_stkpRetry('po'):''}</p>`;}
function stkpPoLink(id){return/^[A-Za-z0-9_-]{1,40}$/.test(id)?`<a href="#po=${_siEsc(id)}">${_siEsc(id)}</a>`:`<b>${_siEsc(id)}</b>`;}   // the PO page's own address (js/po-registry.js)
const _stkpRaised=p=>'raised '+_siPoDateText(p.day)+(p.start?', started '+_siPoDateText(p.start):'');
function _stkpPoSays(r,it,today){   // [the state in words, counted or not and why]
  const day=_siPoDateText,n=_siAxDayNum(today)-_siAxDayNum(r.start||r.day),late=r.st!=='received'&&_stkpLate(it,n),C=_SI_PO,oldie='Old PO, not counted';
  const at=typeof porStageLabel==='function'&&r.stage!=='unknown'?porStageLabel(r.stage):'';
  const st={draft:'Draft, not started',cancelled:'Cancelled',reserved:'Not started in the app',started:!at||r.stage==='cutting'?'Started, not cut yet':'At '+at+', the cut is not recorded',cut:'Cut'+(at?', now at '+at:''),received:'Received'+(r.got?' on '+day(r.got):', day not recorded')+(r.v==='open'?', waiting to show in Shopify':'')}[r.st];
  const why={draft:'Not counted until it is started',cancelled:'Not counted',none:'Not counted: it has no number of pieces',arrived:r.sure===false?'Not counted: it is for overselling, so its pieces should already be in the Shopify stock. Not checked, there is no stock history':`Not counted: Shopify stock rose on ${day(r.on)}, so its pieces are already in the stock`,
    legacy:oldie,old:r.legacy?oldie:`Too old, not counted: ${r.start?'started':'raised'} ${C.expiryDays} days ago or longer`,gone:`Not counted: received ${C.gotDays} days ago or longer, so its pieces should be in the Shopify stock by now`,
    open:r.up>0?`Counted: ${_stkpWords(r.qty-r.up,'piece','pieces')}. The other ${r.up} are for overselling and already in the Shopify stock`:'Counted'+(r.st==='cut'?', the cut pieces':r.st==='received'?` until Shopify shows them, ${C.gotDays} days at most`:', the ordered pieces')+(r.up===0?'. For overselling, not seen on Shopify yet':'')}[r.v];
  return[st+(r.v==='open'&&late>0?`. Late by ${_stkpWords(late,'day','days')}`:''),why];
}
function _stkpPoList(it,code,today){   // every PO of one product
  const l=_siPoList(code,today),head='<h2 class="stkp-h2">Every PO of this product</h2>';
  if(!l)return head+`<p class="stkp-none">The open POs are not known now, so none are listed.</p>`;
  if(!l.length)return head+`<p class="stkp-none">No PO of the last ${_SI_PO.readDays} days.</p>`;
  return head+`<ul class="stkp-pos" id="stkp-pos">${l.map(r=>{const[a,b]=_stkpPoSays(r,it,today);
    return`<li id="stkp-po-${_siEsc(r.id)}"${r.v==='open'?' class="on"':''}><span>${stkpPoLink(r.id)}<small>${_siEsc(_stkpRaised(r))}</small></span><b>${r.qty==null?'Pieces not known':_stkpWords(r.qty,'piece','pieces')}</b><span>${_siEsc(a)}<small>${_siEsc(b)}.</small></span></li>`;}).join('')}</ul>`;
}
function _stkpOld(plan){   // the POs that were read and do not count for being old: old style (not the finished ones), or raised too long ago
  if(_siPoState!=='ok')return'';
  const l=[..._siPoByCode.keys()].flatMap(c=>_siPoList(c,plan.today).filter(p=>p.legacy?p.st!=='received'&&(p.v==='legacy'||p.v==='old'):p.v==='old')).sort((a,b)=>a.day<b.day?1:a.day>b.day?-1:a.id<b.id?1:-1);
  const style=l.filter(p=>p.legacy).length,aged=l.length-style,days=`raised ${_SI_PO.expiryDays} days ago or longer`;
  const cap=_siPoRead>=_SI_PO.readCap?` Only the newest ${_stkpN(_SI_PO.readCap)} POs are read.`:'';
  return l.length||cap?_stkpNote('',`<b>${_stkpWords(l.length,'old PO is','old POs are')} not counted:</b> ${[style?_stkpN(style)+' old style':'',aged?_stkpN(aged)+' '+days+' (a PO that waited as a draft: started)':''].filter(Boolean).join(', ')||'none'}. POs raised more than ${_SI_PO.readDays} days ago are not read at all.${cap}`
    +(l.length?`<details class="stkp-miss" id="stkp-old"${_stkp.old?' open':''} ontoggle="window.stkpOpenOld(this.open)"><summary id="stkp-old-s">See the ${_stkpWords(l.length,'PO','POs')}</summary><ul>${l.map(p=>`<li id="stkp-old-${_siEsc(p.id)}">${stkpPoLink(p.id)} <a href="${_siEsc(_stkpHref('make',_stkp.sub.make,p.code))}">${_siEsc(p.code)}</a><small>${_siEsc(_stkpRaised(p))}, ${_stkpWords(p.qty,'piece','pieces')}, ${p.legacy?'old style':days}</small></li>`).join('')}</ul></details>`:''),'stkp-oldpo'):'';
}
const _stkpBtn=(id,on,label,call,n)=>`<button type="button" class="stkp-btn" id="${id}" aria-pressed="${on?'true':'false'}" onclick="${call}">${label}${n==null?'':`<span>${_stkpN(n)}</span>`}</button>`;

/* Making days that somebody typed in Inventory Intel on this device, before the library had a place for them. Only read here, never changed or removed.
   One that stands on the product in the library with the same number is not listed any more. */
function _stkpTyped(){
  const read=k=>{try{const v=JSON.parse(localStorage.getItem(k)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return{};}},days=v=>{const n=Math.round(Number(v));return n>=1&&n<=365?n:0;};
  const lib=_plibD&&_plibD.art?_plibModel():null,done=(c,d)=>{const it=lib&&lib.by.get(c);return!!(it&&it.a&&it.a.leadDays===d);};
  const one=Object.entries(read('groovy-si-leadtimes-article')).map(([c,v])=>[c.toUpperCase(),days(v)]).filter(x=>x[1]&&!done(...x)).sort((a,b)=>a[0]<b[0]?-1:1);
  const all=Object.entries(read('groovy-si-leadtimes')).map(([k,v])=>[{tops:'All tees and tops',heavy:'All hoodies, jackets, denim and bottoms',other:'Everything else'}[k],days(v)]).filter(x=>x[0]&&x[1]),n=one.length+all.length;
  return n?_stkpNote('',`<b>You typed ${_stkpWords(n,'lead time','lead times')} here before:</b> put ${n===1?'it':'them'} on the product in the library. They count in no number here.<details class="stkp-miss" id="stkp-typed-l"><summary id="stkp-typed-s">See ${n===1?'it':'them'}</summary><ul>`
    +one.map(([c,d])=>`<li><a ${stkpLibLink('p/'+encodeURIComponent(c))}>${_siEsc(c)}</a> ${_stkpWords(d,'day','days')}</li>`).concat(all.map(([t,d])=>`<li>${t}: ${_stkpWords(d,'day','days')}</li>`)).join('')+'</ul></details>','stkp-typed'):'';
}

/* ── the words on top of each list: [question, headline, lead] ── */
function _stkpHead(plan,sub){
  const T=plan.T,M=plan.make,se=plan.season,end=_stkpDay(plan,se.left),nm=se.name.toLowerCase(),money=!_siMoneyHidden();
  const worth=x=>money?', worth '+_stkpRs(x.value)+' at selling price'+(x.noPrice?' ('+x.noPrice+' of them have no price and are not in the money)':''):'';
  const sug=(x,w)=>x.sug>0?' '+_stkpN(x.sug)+' '+w+' rest on seasons nobody approved yet: each of those rows says so.':'';
  const pr=n=>n===1?'product':'products';
  if(sub==='now'){const t=stkpSum(M.now),must=stkpSum(M.now.filter(i=>i.days.must)),on=t.n-must.n;
    return['What should we make next?',t.n?`Up to ${_stkpN(t.pcs)} pieces in ${_stkpN(t.n)} ${pr(t.n)}, if today's pace holds. A careful count is ${_stkpN(t.care)}.`:'Nothing needs a PO today.',
      (must.n?`<b>${_stkpN(must.pcs)} pieces</b> in ${_stkpN(must.n)} ${pr(must.n)} must sell by ${end} (careful: ${_stkpN(must.care)}). `:'')+(t.n?`${_stkpN(on)} ${on===1?'product sells':'products sell'} on after ${nm}. `:'')
      +(money&&T.losing.make>0?`Empty sizes in these products lose up to <b class="stkp-bad">${_stkpRs(T.losing.make)} a day</b>. `:'')+(plan.state.pos==='ok'?'Pieces on open POs are already taken off.':'Take off what is already in production.')];}
  if(sub==='next'){const t=stkpSum(M.next);return['What should be ready for next season?',`${_stkpN(t.n)} ${pr(t.n)}, ${_stkpN(t.pcs)} pieces${worth(t)}.`,'These rest now. The number is an estimate from the same season last year, less returns and less today\'s stock. Each row says when to start.'+sug(t,'pieces')];}
  if(sub==='small'){const t=stkpSum(M.small);return['Which top-ups are too small for a PO?',`${_stkpN(t.n)} ${pr(t.n)}, ${_stkpN(t.pcs)} pieces in all.`,`Fewer than ${STK.minPO} pieces are counted for each. `+'They wait, or join the next PO of the same product.'];}
  if(sub==='empty'){const t=T.empty;return['Which sizes were empty all month?',`${_stkpWords(t.sizes,'size','sizes')} in ${_stkpN(t.n)} ${pr(t.n)}: about ${_stkpN(t.pcs)} pieces, an estimate.`,
    'A size that was empty for all 30 days has no pace of its own. The estimate is the pace of the product\'s sizes in stock, times the usual share of that size in its kind. It is in the pieces to make when the other sizes need pieces too; for the estimate alone there is no PO.'
    +(t.unknown?` ${_stkpN(t.unknown)} ${t.unknown===1?'size has':'sizes have'} too few sales to go on: not known.`:'')];}
  if(sub==='order'){const t=stkpSum(M.order);return['What should we order from suppliers?',`${_stkpN(t.n)} bought-in ${pr(t.n)}, ${_stkpN(t.pcs)} pieces${worth(t)}.`,`Not made here, so there is no PO: the same count, to order again. The supplier's delivery time is not known, so ${STK.baseDays} days are counted. Any quantity is listed, also under ${STK.minPO}.`];}
  if(sub==='end'){const t=T.end;return[`What is left when ${nm} ends?`,`${_stkpN(t.pcs)} pieces in ${_stkpN(t.n)} ${pr(t.n)} will still be here on ${end}, at today's pace${worth(t)}.`,'It is not lost: most of it sells again in a later season. For each one choose: <b>keep it until then, or discount it now</b>.'+sug(t,'of these pieces')];}
  if(sub==='long'){const t=T.long;return['What is more than 6 months of stock?',`${_stkpN(t.pcs)} pieces in ${_stkpN(t.n)} ${pr(t.n)} that sell all year${worth(t)}.`,'No end date: these sell in every season, only slowly. The pieces counted are those beyond six months at today\'s pace.'];}
  if(sub==='rest'){const t=T.rest;return['What is resting until its season?',`${_stkpN(t.pcs)} pieces in ${_stkpN(t.n)} ${pr(t.n)}${worth(t)}.`,`Out of season, so today's sales do not judge this stock. One check is made: <b>${_stkpN(t.over)} pieces</b> are more than these products sold in all of their last season, after returns.`+sug(t,'pieces')];}
  const t=T.dead;return['What has stopped selling?',`${_stkpN(t.n)} ${pr(t.n)}, ${_stkpN(t.pcs)} pieces had no sale for ${STK.dead} days while in season${worth(t)}.`,'Days when the product was out of stock or out of season are not counted.'];
}
function _stkpHow(plan,sec){
  const T=plan.T,pc=x=>Math.round(x*100),money=!_siMoneyHidden(),l=sec==='make'?[
    `Pace = the pieces a day of each size over its last ${STK.inStock} days in stock, after returns.`,
    `Count = pace x the selling days counted (${STK.sell} + making days + ${STK.safety}, and never past the end of its season), less stock and less open POs.`,
    `Pieces are cut by ratio, ${POW_LAYER} at most in one layer of fabric, so the count is laid in whole layers: ratio x layers. That can be a little more or less than the count. New PO shows the same pieces.`,
    'A size that is empty cannot sell while its PO is being made, so those days are not made for.',
    `Careful = the same count with the pace ${pc(plan.slow)}% slower once the pieces arrive and, where the season ends first, the PO ${plan.late} days late.`,
    `Making days: ${STK.baseDays}, plus ${STK.printDays} for printing, ${STK.embDays} for embroidery or patches, ${STK.dyeDays} for garment dye. Days typed on the product win, then its last 3 finished POs.`,
    'Losing a day is "up to": it assumes no buyer took another size or another product.'+(money&&T.losing.n?` The whole shop loses up to ${_stkpRs(T.losing.day)} a day in ${_stkpWords(T.losing.n,'product','products')}.`:''),
    plan.returns==null?'Returns are not known yet, so the pace is before returns.':`Returns: ${pc(plan.returns)}% of the shop's pieces ordered ${_SI_NA_RETSPAN} came back (refused, sent back or exchanged). A product with few orders is pulled to that share.`,
    T.now.retHigh?`${_stkpWords(T.now.retHigh,'product','products')} had ${pc(STK.retHigh)}% or more of ${T.now.retHigh===1?'its':'their'} pieces returned and ${T.now.retHigh===1?'stands':'stand'} at the end: check the size chart and the quality first.`:'',
    `Open POs: a started PO counts with its ordered pieces, a cut one with its cut pieces, a received one until Shopify shows it (${_SI_PO.gotDays} days at most). Pieces put up early for overselling are in the stock, so they are not taken off again. A draft, a cancelled PO and one raised ${_SI_PO.expiryDays} days ago or longer (a PO that waited as a draft: started) do not count.`,
    'Only new-style POs count. An old-style PO lowers no quantity, whatever its age: the row only says that there is one.',
    'Open POs are live: a change shows here by itself. Stock is not live: it is read from Shopify twice a day, at about 10 am and 10 pm.',
    `A PO is ${STK.minPO} pieces or more of one colour, counted with the estimates and before whole layers. Smaller needs are under Small top-ups.`
  ]:[
    'Left = stock less pace x the days until its season ends.',
    'For a product that sells all year: the pieces beyond six months of stock at today\'s pace.',
    'Resting = out of season today. Its stock is checked against what it sold in all of its last season.',
    `No sale = ${STK.dead} days in season and in stock without a sale.`,
    money?'Money is pieces x today\'s selling price.':''
  ];
  l.push('What is not known is never counted as 0: such products stand under "Not counted".','An ignored product is in no list.');
  return`<details class="stkp-how" id="stkp-how"${_stkp.how?' open':''} ontoggle="window.stkpOpenHow(this.open)"><summary id="stkp-how-s">How is this counted?</summary><ul>${l.filter(Boolean).map(x=>`<li>${_siEsc(x)}</li>`).join('')}</ul></details>`;
}

/* ── honest states ── */
const _stkpNote=(cls,html,id)=>`<div class="stkp-note${cls?' '+cls:''}"${id?` id="${id}"`:''} role="${cls==='bad'?'alert':'status'}">${html}</div>`;
const _stkpRetry=(what,label)=>`<button type="button" class="stkp-btn" id="stkp-retry-${what}" onclick="window.stkpAgain('${what}')">${label||'Retry'}</button>`;
function _stkpMissing(plan,part){   // part: 'season' = the products without a season (on top), 'rest' = the others that are not counted (under the list)
  const all=plan.T.all-plan.T.ignored,no=plan.missing.filter(m=>m.why==='No season yet'),rest=plan.missing.filter(m=>m.why!=='No season yet'),owner=typeof _plibOwner==='function'&&_plibOwner();
  const li=m=>`<li><b>${_siEsc(m.code||'No code')}</b> ${_siEsc(m.name)}<small>${_siEsc([m.stock==null?'stock not known':_stkpN(m.stock)+' in stock',m.why,m.hint?'old mark: '+m.hint:''].filter(Boolean).join(' · '))}</small></li>`;
  const list=(l,id)=>`<details class="stkp-miss" id="${id}"${_stkp.miss?' open':''} ontoggle="window.stkpOpenMiss(this.open)"><summary id="${id}-s">See the ${_stkpWords(l.length,'product','products')}</summary><ul>${l.map(li).join('')}</ul></details>`;
  let h='';
  if(part!=='rest'&&no.length)h+=_stkpNote('warn',`<b>Seasons are not in the library yet: ${_stkpN(no.length)} of ${_stkpN(all)} products have none, so they are not counted.</b> `
    +`<a id="stkp-lib" ${stkpLibLink(owner?'tags/load':'')}>${owner?'Load seasons in the library':'Open the Product library'}</a>`+list(no,'stkp-miss-season'),'stkp-noseason');
  if(part!=='season'&&rest.length)h+=_stkpNote('',`<b>Not counted: ${_stkpWords(rest.length,'more product','more products')}.</b> The reason stands beside each.`+list(rest,'stkp-miss-rest'),'stkp-nocount');
  return h;
}
function _stkpSide(plan){   // parts that could not be read: said once each, with a Retry that reloads only that part
  const s=plan.state;let h='';
  if(s.pos==='error')h+=_stkpNote('warn','Open POs could not be read, so none are taken off. '+_stkpRetry('po'),'stkp-nopo');
  else if(s.pos!=='ok')h+=_stkpNote('','Reading the open POs. Until then none are taken off.','stkp-popend');
  if(!_plibRun&&['art','sea'].some(k=>(_plibD.P[k]||{}).err))h+=_stkpNote('warn','The Product Library could not be checked for changes, so a season may be old. '+_stkpRetry('lib'),'stkp-oldlib');
  if(s.ignore==='error')h+=_stkpNote('warn','The ignore list could not be read, so ignored products are shown too. '+_stkpRetry('ignore'),'stkp-noig');
  if(!s.returns)h+=_stkpNote('','Returns are not known yet, so every pace is before returns.','stkp-noret');
  return h;
}
function _stkpWait(r){
  const p=r.plan;
  if(r.st==='ask'||r.st==='load')return _stkpNote('',r.st==='ask'?'Reading the Product library\'s copy on this device.':'Loading the stock and the sales.','stkp-wait');
  if(r.st==='broken')return _stkpNote('bad','The count could not be made. Nothing is shown rather than a wrong number. '+_stkpRetry('paint'),'stkp-broken');
  if(r.st==='nostock')return _stkpNote('warn','Today\'s stock count from Shopify is not here yet, so nothing is counted.','stkp-nostock');
  if(r.st==='nolib')return _plibRun?_stkpNote('','Loading the Product Library.','stkp-wait'):_stkpNote('bad','<b>The Product Library could not be loaded.</b> Without it no season is known, so nothing is counted. '+_stkpRetry('lib'),'stkp-liberr');
  if(r.st==='hist')return _stkpNote('','<b>Counting days in stock.</b> The stock history is being read, once on this device. Until it is here no pace is known, so no number is shown.','stkp-wait');
  if(r.st==='histerr')return _stkpNote('bad','<b>The stock history could not be read.</b> Without it the days in stock are not known, so nothing is counted. '+_stkpRetry('hist'),'stkp-histerr');
  if(r.st==='few')return _stkpNote('warn',`<b>The days in stock are not known yet.</b> Only ${_stkpN(p.state.sizeDays)} of the last ${STK.inStock} days have a stock count by size, and ${STKD_KNOWN} are needed. `+_stkpRetry('hist','Read the stock history again'),'stkp-few');
  return'';
}

/* ── one product ── */
function _stkpFind(plan,code){
  const it=plan.by.get(code)||plan.items.find(i=>i.code===code);if(it)return{it};
  const m=plan.missing.find(x=>x.id===code||x.code===code);return m?{m}:{};
}
function _stkpSizeTable(plan,it){
  const money=!_siMoneyHidden(),nk='Not known',n=x=>x==null?nk:_stkpN(x),p=stkpPcs(it);
  const H=['Size','In stock now','Days in stock, of '+STK.inStock,'Sold in those days','A day, after returns','Lasts','On open POs','Careful count','Counted'].concat(p.fit?['Make']:[],['Left over'],money?['Losing a day']:[],['Why']);
  const cnt=(z,k)=>z.off?'None':z.est!=null?'about '+_stkpN((z[k]||0)+z.estMake):n(z[k]);   // what was counted; an estimate says so
  const row=z=>{
    const c=_stkpSizeClass(it,z),says=[];
    if(z.off)says.push('Not a size made here');
    if(z.q<0)says.push(_stkpWords(-z.q,'piece is','pieces are')+' sold and not delivered yet');
    if(z.empty)says.push('Empty all month, so it has no pace of its own'+(z.est==null?'':': its count is an estimate'));
    else if(c)says.push(_STKP_SIZE_SAYS[c]);
    if(it.mode==='last')says.push('Counted for the whole product from last year, shared out by size');
    if(z.on===null&&it.mode==='sizes')says.push('Days in stock not known');
    const lasts=z.q==null?nk:z.q<=0?'Empty':z.lasts==null?(z.pace===0?'No sale':nk):_stkpWords(Math.round(z.lasts),'day','days');
    const v=[`<b>${_siEsc(z.z)}</b>`,`<span class="${c==='out'?'stkp-bad':''}">${n(z.q)}</span>`,n(z.on),n(z.sold),_stkpD1(z.pace),lasts,z.po?_stkpN(z.po):'None',cnt(z,'care'),cnt(z,'make')]
      .concat(p.fit?[p.sizes[z.z]?`<b>${_stkpN(p.sizes[z.z])}</b>`:'None']:[],[z.left==null?(z.q>0&&it.mode!=='sizes'?nk:'None'):_stkpN(z.left)],money?[z.lostDay==null?nk:z.lostDay>0?`<span class="stkp-bad">${_stkpRs(z.lostDay)}</span>`:'0']:[],[_siEsc(says.join('. '))]);
    return`<tr>${v.map((x,i)=>`<td data-h="${_siEsc(H[i])}">${x}</td>`).join('')}</tr>`;
  };
  return`<div class="stkp-tw" id="stkp-tw" tabindex="0" role="region" aria-label="Counts by size"><table class="stkp-t"><thead><tr>${H.map(h=>`<th scope="col">${_siEsc(h)}</th>`).join('')}</tr></thead><tbody>${it.sizes.map(row).join('')}</tbody></table></div>`;
}
function _stkpProduct(plan,sec,sub){
  const code=_stkp.code,f=_stkpFind(plan,code),list=_stkpRows(plan,sec,sub),at=list.findIndex(i=>i.id===code),subName=(_stkpSubs(sec).find(x=>x[0]===sub)||[])[1];
  const back=`<a class="stkp-btn" id="stkp-back" href="${_stkpHref(sec,sub)}">Back to the list</a>`;
  const step=(id,i,label)=>i?`<a class="stkp-btn" id="${id}" href="${_siEsc(_stkpHref(sec,sub,i.id))}">${label}</a>`:`<span class="stkp-btn off" id="${id}" aria-disabled="true">${label}</span>`;
  const nav=`<div class="stkp-bar stkp-nav">${back}${step('stkp-prev',at>0?list[at-1]:null,'Previous')}${step('stkp-next',at>=0?list[at+1]:null,'Next')}<span class="stkp-at">${at>=0?(at+1)+' of '+list.length+' in '+_siEsc(subName):'Not in this list now'}</span></div>`;
  const path=`<nav class="stkp-path" aria-label="Where you are"><a href="${_stkpHref(sec)}">${_STKP_NAME[sec]}</a><i>/</i><a href="${_stkpHref(sec,sub)}">${_siEsc(subName)}</a><i>/</i><b>${_siEsc(code)}</b></nav>`;
  const it=f.it;
  if(!it)return path+nav+`<h1 class="stkp-h" id="stkp-h" tabindex="-1">${f.m?_siEsc(f.m.name)+' is not counted':'There is no product with the code '+_siEsc(code)+' in the count'}</h1>`
    +(f.m?`<p class="stkp-lead">${_siEsc(f.m.why)}${f.m.hint?'. Old mark: '+_siEsc(f.m.hint):''}. <a ${stkpLibLink('p/'+encodeURIComponent(f.m.code||code))}>Details and approval</a></p>`:'')+_stkpLive()+_stkpPoList(null,code,plan.today);
  const d=it.days,p=it.p,L=stkpPcs(it),day=n=>_stkpDay(plan,n),money=!_siMoneyHidden(),S=[];
  if(it.ignored)S.push(`<p class="stkp-ig" id="stkp-ig"><b>Ignored${_siIgUntilText(it.id)==='never'?' for good':_siIgUntilText(it.id)?' until '+_siEsc(_siAxFmtDay(_siIgUntilText(it.id))):''}.</b> It is in no list and in no total. <button type="button" class="stkp-btn" id="stkp-undo" data-code="${_siEsc(it.id)}" onclick="window._siIgRestore(this.dataset.code)">Undo: bring it back</button></p>`);
  if(it.make==null)S.push(`<p><b>Not counted.</b> ${_siEsc(it.why0||'The stock is not known')}.</p>`);
  else if(it.buy)S.push(`<p><b>${it.make>0&&d.live?'Order '+_stkpWords(it.make,'piece','pieces')+' from the supplier.':'Nothing to order now.'}</b></p>`);
  else if(!it.made)S.push('<p><b>Not made here</b>, so no PO is suggested.</p>');
  else if(L.n>0)S.push(`<p><b>Make ${_stkpWords(L.n,'piece','pieces')}${d.live?'':' for its season'}.</b> ${_siEsc(stkpMakeSay(it))}${L.care==null?'':' A careful count is '+_stkpN(L.care)+'.'} ${it.isPO?'':'Too small for a PO of its own (fewer than '+STK.minPO+' counted). '}${d.live?'A PO today arrives '+day(it.making.days)+(d.must?', with '+_stkpWords(_stkpSellDays(it),'day','days')+' to sell before its season ends '+day(d.run):' and it sells on')+'.':'Its season starts '+day(d.wait)+', so start by '+day(it.startIn)+'.'}</p>`);
  else if(!it.ignored)S.push(`<p><b>${it.make>0?'None of its sizes in the library can be on a PO':'Nothing to make now'}.</b></p>`);
  if(money&&it.lostDay>0)S.push(`<p><b class="stkp-bad">Losing up to ${_stkpRs(it.lostDay)} a day</b> while sizes are empty.</p>`);
  if(it.left>0)S.push(`<p><b class="stkp-warn">${_stkpN(it.left)} of ${_stkpN(it.stock)} pieces ${d.ends?'will be left when its season ends '+day(d.run):'are more than six months of stock'}</b>${money&&it.leftValue!=null?', '+_stkpRs(it.leftValue)+' at selling price':''}.${it.needPace!=null?' It sells '+_stkpD1(it.pace)+' a day and needs '+_stkpD1(it.needPace)+' to clear.':''}</p>`);
  if(!d.live&&it.stock>0)S.push(`<p>Resting until ${day(d.wait)} with ${_stkpN(it.stock)} pieces${it.restOver>0?', <b class="stkp-warn">'+_stkpN(it.restOver)+' more than it sold in all of its last season</b>':''}.</p>`);
  if(it.dead)S.push(`<p><b class="stkp-warn">No sale for ${STK.dead} days</b> in season and in stock.</p>`);
  const facts=['Sells in '+_siEsc((p.seasons||[]).join(', '))+(p.seasonOk?'':' (suggested, not approved)'),'Making takes '+_stkpWords(it.making.days,'day','days')+' ('+_siEsc(it.making.from.charAt(0).toLowerCase()+it.making.from.slice(1))+')',
    it.returns==null?'Returns not known':Math.round(it.returns*100)+'% comes back, used in the pace'].concat(money?['Selling price '+(it.price==null?'not known':_stkpRs(it.price))]:[],p.launched?['On sale since '+_siEsc(_siAxFmtDay(p.launched))]:[]);
  const canIg=!_siMoneyHidden()&&_SI_IG_CODE.test(it.id);
  const links=`<div class="stkp-bar stkp-links"><button type="button" class="stkp-btn" id="stkp-sales" data-code="${_siEsc(it.code||it.id)}" onclick="window._siSkuOpen(this.dataset.code)">Sales history</button>`
    +`<a class="stkp-btn" id="stkp-details" ${stkpLibLink('p/'+encodeURIComponent(it.code||it.id))}>Details and approval</a>`
    +(it.ignored||!canIg?'':`<button type="button" class="stkp-btn" id="stkp-ignore" data-code="${_siEsc(it.id)}" onclick="window._siIgOpen(this.dataset.code)">Ignore this product</button>`)+`</div>`;
  return path+nav+`<div class="stkp-ph">${_stkpPic(p,true)}<div><p class="stkp-q">${_siEsc([it.code||'No code',it.cat,it.sub].filter(Boolean).join(' · '))}</p><h1 class="stkp-h" id="stkp-h" tabindex="-1">${_siEsc(it.name)}</h1><p class="stkp-lead">${facts.join('. ')}.</p>${_stkpChips(it)?`<p class="stkp-why">${_stkpChips(it)}</p>`:''}</div></div>`
    +`${_stkpLive()}<div class="stkp-sum" id="stkp-sum">${S.join('')}</div>${links}`
    +`<h2 class="stkp-h2">Why these numbers?</h2><ul class="stkp-reasons">${_stkpWhy(it).map(t=>`<li>${_siEsc(t)}</li>`).join('')||'<li>Nothing special to say.</li>'}</ul>`
    +(it.ignored?'':`<details class="stkp-how" id="stkp-do"${_stkp.act?' open':''} ontoggle="window.stkpOpenDo(this.open)"><summary id="stkp-do-s">What each person does</summary>${_siNaAdvice(it,sec)}</details>`)
    +_stkpPoList(it,it.code||it.id,plan.today)
    +`<h2 class="stkp-h2">Every size, with its counts</h2>${_stkpLegend()}${_stkpSizeTable(plan,it)}`;
}

/* ── the section ── */
function _stkpListHtml(plan,sec,sub){
  const key=sec+'/'+sub,rows=_stkpRows(plan,sec,sub),at=_stkp.after&&_stkp.after.row?rows.findIndex(i=>i.id===_stkp.after.row):-1;
  if(at>=_STKP_FIRST)_stkp.all[key]=true;                                       // Back lands on its row, also when it was far down
  const shown=_stkp.all[key]?rows:rows.slice(0,_STKP_FIRST),[q,h,lead]=_stkpHead(plan,sub),s=_stkp.sort[key]||'',T=plan.T.now,end=_stkpDay(plan,plan.season.left);
  const first={now:'Losing most a day',small:'Losing most a day',order:'Losing most a day',empty:'Biggest estimate'}[sub]||'Most money';
  const own=_stkp.slow==null&&_stkp.late==null;
  const care=sub==='now'?`<div class="stkp-bar stkp-care"><span class="stkp-chip${own?'':' w'}">${own?'Careful count, suggested':'What if: not saved'}</span>`
    +`<label for="stkp-slow">pace slower by <input type="number" inputmode="numeric" id="stkp-slow" min="0" max="90" step="1" value="${Math.round(plan.slow*100)}" onchange="window.stkpNum('slow',this.value)"> %</label>`
    +`<label for="stkp-late">PO late by <input type="number" inputmode="numeric" id="stkp-late" min="0" max="30" step="1" value="${plan.late}" onchange="window.stkpNum('late',this.value)"> days</label>`
    +(own?'':`<button type="button" class="stkp-btn" id="stkp-own" onclick="window.stkpNum('own')">Back to ${Math.round(STK.slow*100)}% and ${STK.late} days</button>`)+`</div>`:'';
  const part=sub==='now'&&T.n?`<span class="stkp-grp" role="group" aria-label="Which products"><span class="stkp-lab">Show</span>${_stkpBtn('stkp-p-all',!_stkp.part,'All',"window.stkpSet('part','')",T.n)}${_stkpBtn('stkp-p-must',_stkp.part==='must','Must sell by '+end,"window.stkpSet('part','must')",T.must)}${_stkpBtn('stkp-p-on',_stkp.part==='on','Sells on',"window.stkpSet('part','on')",T.n-T.must)}</span>`:'';
  const order=`<span class="stkp-grp" role="group" aria-label="Order by"><span class="stkp-lab">Order by</span>${_stkpBtn('stkp-o-0',!s,first,"window.stkpSet('sort','')")}${_stkpBtn('stkp-o-pcs',s==='pcs','Most pieces',"window.stkpSet('sort','pcs')")}${sub==='now'?_stkpBtn('stkp-o-days',s==='days','Fewest days to sell',"window.stkpSet('sort','days')"):''}</span>`;
  return`<h1 class="stkp-h" id="stkp-h" tabindex="-1"><span class="stkp-q">${_siEsc(q)}</span>${_siEsc(h)}</h1><p class="stkp-lead">${lead}</p>${sec==='make'?_stkpLive():''}${care}${_stkpHow(plan,sec)}`
    +(rows.length||_stkp.part?`<div class="stkp-bar">${part}${order}</div>${sub==='rest'||sub==='dead'?'':_stkpLegend()}`:'')
    +(rows.length?`<ul class="stkp-list" id="stkp-list" data-n="${rows.length}">${shown.map(i=>_stkpRow(plan,i,sec,sub)).join('')}</ul>`:`<p class="stkp-none" id="stkp-none">Nothing here.</p>`)
    +(shown.length<rows.length?`<button type="button" class="stkp-btn stkp-more" id="stkp-more" onclick="window.stkpSet('all','1')">Show all ${_stkpN(rows.length)}</button>`:'');
}
/* The whole section as markup. Inventory Intel's dispatch calls it; stkpPaint calls it for a redraw that keeps the place. */
function stkpSectionHtml(sec){
  if(!stkpCan()||!_STKP_LISTS[sec])return'';
  if(_stkp.sec!==sec)_stkpMove(sec,_stkp.sub[sec],'');
  const sub=_stkp.sub[sec],r=stkpState(false),plan=r.plan,ok=r.st==='ok';
  const count=k=>ok?`<span>${_stkpN(plan[sec][k].length)}</span>`:'';
  const tabs=`<nav class="stkp-tabs" id="stkp-tabs" aria-label="Lists of ${_STKP_NAME[sec]}">${_stkpSubs(sec).map(([k,l])=>`<a id="stkp-t-${k}" href="${_stkpHref(sec,k)}"${k===sub&&!_stkp.code?' aria-current="page"':k===sub?' class="in"':''}>${l}${count(k)}</a>`).join('')}</nav>`;
  let body;
  if(!ok)body=`<nav class="stkp-path" aria-label="Where you are"><b>${_STKP_NAME[sec]}</b></nav>`+tabs+`<h1 class="stkp-h" id="stkp-h" tabindex="-1">${_STKP_NAME[sec]}</h1>`+(r.st==='nolib'?_stkpWait(r)+(_plibRun?'':stkpBlindHtml(plan,5)+(sec==='make'?_stkpTyped():'')):_stkpWait(r));
  else if(_stkp.code)body=_stkpSide(plan)+_stkpProduct(plan,sec,sub);
  else body=`<nav class="stkp-path" aria-label="Where you are"><a href="${_stkpHref(sec)}">${_STKP_NAME[sec]}</a><i>/</i><b>${_siEsc((_stkpSubs(sec).find(x=>x[0]===sub)||[])[1])}</b></nav>`+tabs+_stkpSide(plan)+_stkpMissing(plan,'season')+_stkpListHtml(plan,sec,sub)+_stkpMissing(plan,'rest')+(sec==='make'?_stkpOld(plan)+_stkpTyped():'');
  if(_stkp.after&&typeof setTimeout==='function')setTimeout(_stkpAfter,0);
  return _stkp.html=`<div class="stkp" id="stkp" data-sec="${sec}" data-sub="${sub}" data-st="${r.st}">${body}</div>`;
}
function _stkpAfter(){   // after a move: the place and the focus
  const a=_stkp.after;_stkp.after=null;if(!a||typeof document==='undefined')return;
  _stkpY(a.y);
  const el=a.focus&&document.getElementById(a.focus)||document.getElementById('stkp-h');
  if(el&&el.focus)try{el.focus({preventScroll:true});}catch(e){}
}
/* Redraw in place. Nothing is touched when the markup is the same; otherwise the scroll place, the focus and a half-typed number are put back. */
function stkpPaint(){
  if(typeof document==='undefined'||!document.getElementById||!_siPlanIs(_siSection)||!stkpCan())return false;
  const el=document.getElementById('si-content');if(!el)return false;
  if(_siFullKey()&&!_siFullHist()){_siRefreshContent();return true;}             // the older months are still being read: Inventory Intel's own gate
  const before=_stkp.html,had=document.getElementById('stkp'),move=_stkp.after,html=stkpSectionHtml(_siSection);
  if(had&&before===html&&!move)return true;
  const a=document.activeElement,id=a&&a.id&&had&&(!had.contains||had.contains(a))?a.id:'',typed=id&&a.tagName==='INPUT'?{v:a.value,s:a.selectionStart,e:a.selectionEnd}:null,y=_stkpY();
  if(move||_stkp.typing===false||!had)el.innerHTML=html;else _siPatch(el,html);
  if(!move){
    _stkpY(y);
    const b=id?document.getElementById(id):null;
    if(b&&b.focus){try{b.focus({preventScroll:true});}catch(e){}if(typed&&b.tagName==='INPUT'&&_stkp.typing!==false){b.value=typed.v;try{b.setSelectionRange(typed.s,typed.e);}catch(e){}}}
  }
  _stkp.typing=undefined;
  if(typeof _siTkPaintSoon==='function')_siTkPaintSoon();
  return true;
}

/* ── what the buttons call ── */
window.stkpSet=function(what,v){
  const key=_stkpListKey();
  if(what==='part')_stkp.part=v==='must'||v==='on'?v:'';
  else if(what==='sort')_stkp.sort[key]=v==='pcs'||v==='days'?v:'';
  else if(what==='all')_stkp.all[key]=true;
  else return false;
  return stkpPaint();
};
window.stkpNum=function(what,v){   // the two what-if numbers of the careful count: kept for this visit, saved nowhere
  if(what==='own'){_stkp.slow=_stkp.late=null;}
  else{const n=Math.round(Number(v)),max=what==='slow'?90:30,def=what==='slow'?Math.round(STK.slow*100):STK.late;if(what!=='slow'&&what!=='late')return false;const x=v===''||!(n>=0)?def:Math.min(max,n);_stkp[what]=x===def&&_stkp[what==='slow'?'late':'slow']==null?null:x;}
  if(_stkp.slow===Math.round(STK.slow*100)&&_stkp.late===STK.late)_stkp.slow=_stkp.late=null;
  _stkp.typing=false;                                                           // the box shows the number that was taken, not the text as typed
  return stkpPaint();
};
window.stkpOpenHow=function(open){_stkp.how=!!open;};
window.stkpOpenDo=function(open){_stkp.act=!!open;};
window.stkpOpenMiss=function(open){_stkp.miss=!!open;};
window.stkpOpenOld=function(open){_stkp.old=!!open;};
window.stkpAgain=function(what){   // Retry reloads only its own part
  if(what==='hist'){const go=()=>{_siAxEnsureHistory(true);stkpPaint();};if(_siHistPromise)_siHistPromise.then(go);else go();}
  else if(what==='po')window._siPoRetry();
  else if(what==='lib'){_plibLoad('failed');_stkpFresh();}
  else if(what==='ignore')window._siMetaRetry();
  return _siMoneyIs(_siSection)?stkmPaint():stkpPaint();
};

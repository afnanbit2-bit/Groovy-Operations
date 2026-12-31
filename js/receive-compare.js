/* receive-compare.js: what Packing booked against what the warehouse received, for the owners. A second view of Receive stock (js/receive-stock.js), prefix whr, same switch.
   It only reads: the transfer documents, the POs already loaded and the receipts. It writes nothing, and no stock figure changes. The comparing is whrCompare in js/receive-core.js.
   A booking has no "arrived" mark in this app, so every open booking is held against everything received since the first receipt. */
const WHR_CMP_MAX=1000;   // documents read of each kind. At the limit the page says its figures are not complete
const _whrC={rows:null,first:0,full:false,err:'',busy:false,same:false};
function whrCanCompare(){return _whrOwner()||(typeof qaCanLook==='function'&&qaCanLook());}
function whrTabsHTML(cmp){
  return'<div class="whr whr-tabs"><div class="whr-seg" role="group" aria-label="View">'+[['','Receive'],['cmp','Booked and received']].map(([v,t])=>`<button type="button" aria-pressed="${cmp===!!v}" onclick="whrView('${v}')">${t}</button>`).join('')+'</div></div>';
}
function whrView(v){
  if(_whr.busy||(_whr.view||'')===v)return;
  _whr.view=v;const b=document.getElementById('fulfill-body');if(b)b.innerHTML=whrSectionHTML();
}
function whrCompareMount(){
  const root=_whr$('whr-cmp');if(!root||!whrCanCompare())return;
  root.onclick=ev=>{const b=ev.target.closest('[data-c]');if(!b)return;if(b.dataset.c==='same'){_whrC.same=!_whrC.same;_whrCmpDraw();}else _whrCmpLoad();};
  if(!_whr.M)_whr.M=plibBars();
  _whrCmpDraw();_whrCmpLoad();
}
async function _whrCmpLoad(){
  if(_whrC.busy)return;_whrC.busy=true;_whrC.err='';_whrCmpDraw();
  try{
    const read=q=>_whrWait(getDocs(q),20000).then(s=>{if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');return s.docs.map(x=>Object.assign({},x.data(),{id:x.id}));});   // the device's own copy can be a part of them
    const[moves,recs]=await Promise.all([read(query(collection(db,'stock_transfers'),limit(WHR_CMP_MAX))),read(query(collection(db,'warehouse_receipts'),orderBy('at','desc'),limit(WHR_CMP_MAX))),
      _whr.M?null:plibBarsLoad().catch(()=>console.warn('[receive] the product names could not be read'))]);
    _whr.M=plibBars()||_whr.M;
    _whrC.full=moves.length>=WHR_CMP_MAX||recs.length>=WHR_CMP_MAX;_whrC.first=recs.length?_whrMs(recs[recs.length-1].at):0;
    _whrC.rows=recs.length?whrCompare(whrBooked(moves,typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]),recs):[];
  }catch(e){_whrC.err=_whrC.rows?'Could not refresh. These are the figures from before.':'Could not be read.';console.warn('[receive] compare:',e&&(e.code||e.message));}
  _whrC.busy=false;_whrCmpDraw();
}
const _WHR_CMP={short:['Short','Less arrived than Packing booked'],over:['Over','More arrived than Packing booked'],none:['Not booked','Arrived, but Packing has no booking'],same:['Same','Booked and received match']};
function _whrCmpRow(r){
  const n=x=>x.toLocaleString('en-US'),name=_whrName(r.a);
  return`<div class="whr-cr ${r.k}"><div class="whr-ca"><b>${_whrE(name)}</b>${name===r.a?'':`<span class="whr-how">${_whrE(r.a)}</span>`}</div><div><span class="whr-how">Size</span><b>${_whrE(r.z)}</b></div>`
    +(r.exp===null?'<div class="whr-cn whr-mut">Nothing to compare with</div>':`<div><span class="whr-how">Booked</span><b>${n(r.exp)}</b></div>`)
    +`<div><span class="whr-how">Received</span><b>${n(r.got)}</b></div>`
    +(r.exp===null?'':`<div class="whr-cd"><span class="whr-how">Difference</span><b>${r.k==='short'?n(-r.d)+' short':r.k==='over'?n(r.d)+' over':'None'}</b></div><div class="whr-cp whr-how">${r.po?`Likely PO (estimate): ${_whrE(r.po)}`:''}${r.got?'':'<br>Nothing received yet'}</div>`)+'</div>';
}
function _whrCmpDraw(){
  const root=_whr$('whr-cmp');if(!root)return;
  const C=_whrC,R=C.rows||[],of=k=>R.filter(r=>r.k===k),pcs=k=>k==='none'?of(k).reduce((n,r)=>n+r.got,0):of(k).reduce((n,r)=>n+Math.abs(r.d),0);
  const day=C.first?new Date(C.first).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Karachi'}):'';
  root.innerHTML=`<section class="whr-card whr-r"><div><h2>Booked by Packing, received by the warehouse</h2><div class="whr-how">${day?'Every open Packing booking against everything received since '+day+'. ':''}Counted per article and size, not per PO. Nothing here changes any stock figure.</div></div><button type="button" class="whr-btn" data-c="load" ${C.busy?'disabled':''}>${C.busy?'Reading':'Refresh'}</button></section>`
    +(C.err?`<div class="whr-say bad" role="alert"><span>${C.err}</span><button type="button" class="whr-btn" data-c="load">Try again</button></div>`:'')
    +(C.full?`<div class="whr-say ask" role="alert">Only ${WHR_CMP_MAX.toLocaleString('en-US')} records of each kind are read, so these figures are not complete.</div>`:'')
    +(!C.rows?C.err?'':'<section class="whr-card whr-mut">Loading.</section>'
    :!R.length?'<section class="whr-card"><b>Nothing received yet</b><div class="whr-mut">The comparison starts with the first saved receipt.</div></section>'
    :`<div class="whr-tiles">${['short','over','none'].map(k=>`<section class="whr-card"><span>${_WHR_CMP[k][0]}</span><b class="whr-big">${pcs(k).toLocaleString('en-US')}</b><span class="whr-how">${pcs(k)===1?'piece':'pieces'} in ${of(k).length} ${of(k).length===1?'size':'sizes'}</span></section>`).join('')}</div>`
      +(R.some(r=>r.k!=='same')?'':'<section class="whr-card"><b>No differences</b></section>')
      +['short','over','none'].filter(k=>of(k).length).map(k=>`<section class="whr-card"><h2>${_WHR_CMP[k][0]}</h2><div class="whr-how">${_WHR_CMP[k][1]}</div>${of(k).map(_whrCmpRow).join('')}</section>`).join('')
      +(of('same').length?`<section class="whr-card"><button type="button" class="whr-fold" data-c="same" aria-expanded="${C.same}"><span>${of('same').length} ${of('same').length===1?'size matches':'sizes match'}</span><span>${C.same?'Hide ▴':'Show ▾'}</span></button>${C.same?of('same').map(_whrCmpRow).join(''):''}</section>`:''));
}
if(typeof window!=='undefined')window.whrView=whrView;

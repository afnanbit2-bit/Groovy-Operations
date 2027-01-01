/* accounts.js: the one menu entry "Accounts". Prefix acn. It holds the pages of five modules under one bar of parts and adds one page of its own, Overview ("accounts").
   Who sees a part is asked of the module itself (maCanSee, vnaCanSee, fspCanSee, _canViewCash), never decided here; a module that did not load is closed.
   The bar is #acn-bar, beside #main-content, because every module writes #main-content whole. showPage (js/shared.js) calls acnShow for every page: it draws the bar, or takes it away.
   Overview keeps no figure and works none out: it asks the modules. It is behind the lock of Master Accounts (maGate). Never one total of all parts: see _ACN_WHY.
   Browser Back: an entry of the history says its page, {acn: page id}. Vendors and Fabric suppliers add their own places to it ({vna,p,up}, js/vendor-accounts.js), and an entry of theirs alone says its page in p. */
const _acnCan=f=>{try{return f()===true;}catch(_){return false;}};
const _acnMa=()=>typeof maCanSee==='function'&&maCanSee();
/* A part: its pages as [page id, name, pages opened from it]. */
const ACN_PARTS=[
  {k:'over',name:'Overview',can:_acnMa,tabs:[['accounts','All accounts'],['ma-overview','Today']]},
  {k:'money',name:'Money',can:_acnMa,tabs:[['ma-money','Cash and bank',['ma-holder']],['ma-in','Money in'],['ma-out','Money out']]},
  {k:'vendors',name:'Vendors',can:()=>typeof vnaCanSee==='function'&&vnaCanSee(),tabs:[['vendor-accounts','Vendors']]},
  {k:'fabric',name:'Fabric suppliers',can:()=>typeof fspCanSee==='function'&&fspCanSee(),tabs:[['fabric-suppliers','Fabric suppliers']]},
  {k:'store',name:'Store',can:()=>typeof _canViewCash==='function'&&_canViewCash(),tabs:[['acct-ledger','Store',['acct-vendors','acct-vendor','acct-category','acct-runner','acct-consumables','acct-review']]]},
  {k:'ledger',name:'Ledger and closing',can:_acnMa,tabs:[['ma-ledger','Ledger'],['ma-parties','Other parties',['ma-party']],['ma-close','Close and audit']]}
];
const _acn={at:'',wired:false,busy:{},fail:{},run:{}};
const acnParts=()=>typeof session!=='undefined'&&session?ACN_PARTS.filter(p=>_acnCan(p.can)):[];
const _acnTab=(p,id)=>p.tabs.find(t=>t[0]===id||(t[2]||[]).includes(id));
const _acnPart=id=>ACN_PARTS.find(p=>_acnTab(p,id));
const _acnE=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');

/* ── the menu ── */
const acnNavHTML=()=>acnParts().length?'<div class="nav-divider"></div><div class="nav-item" id="nav-accounts" onclick="window.acnOpen()">Accounts</div>':'';
const acnMoreItems=()=>acnParts().length?[{iconName:'money',label:'Accounts',onClick:'window.acnOpen()'}]:[];
const _acnKey=()=>'groovy-acn-'+session.u;   // the last page of the bar, a page id and nothing else
window.acnOpen=function(){
  const L=acnParts();if(!L.length)return;
  let last='';try{last=localStorage.getItem(_acnKey())||'';}catch(_){}
  window.showPage(L.some(p=>p.tabs.some(t=>t[0]===last))?last:L[0].tabs[0][0]);
};

/* ── the bar and the browser's Back, for every page that opens ── */
const _acnState=s=>s&&(s.acn||s.vna&&s.p)||'';
function acnShow(id){
  const was=_acn.at,part=_acnPart(id),h=typeof history!=='undefined'&&history.pushState?history:null;_acn.at=id;
  if(h&&!was&&_acnState(h.state))h.replaceState({acn:id},'');   // the page was loaded again: the entry is of before
  if(h&&was&&was!==id&&_acnState(h.state)!==id&&(part||_acnPart(was)&&!location.hash)){   // its entry is there after Back, and a page with an address of its own (the Product Library) has made it already
    h.replaceState(Object.assign({},h.state,{acn:was}),'');h.pushState({acn:id},'');
    if(part)window.scrollTo(0,0);
  }
  _acnBar(part,id);
  if(!part)return;
  const t=_acnTab(part,id),nav=document.getElementById('nav-accounts');if(nav){nav.classList.add('on');_acnReveal(nav);}
  if(acnParts().includes(part))try{localStorage.setItem(_acnKey(),t[0]);}catch(_){}
}
/* The menu scrolls by itself while the bar is there (css/accounts.css): the marked entry comes into view and the page stays where it is. */
function _acnReveal(nav){
  const m=document.getElementById('sidebar');if(!m||!nav.getBoundingClientRect)return;
  const a=nav.getBoundingClientRect(),b=m.getBoundingClientRect();
  if(a.bottom>b.bottom-8)m.scrollTop+=a.bottom-b.bottom+8;else if(a.top<b.top+8)m.scrollTop+=a.top-b.top-8;
}
function _acnBar(part,id){
  const bar=document.getElementById('acn-bar');if(!bar)return;
  const L=part?acnParts():[],own=L.includes(part)?part:null,html=L.length?_acnBarHTML(L,own,id):'',held=!!bar.contains&&bar.contains(document.activeElement);
  bar.hidden=!html;
  if(bar._h!==html){bar.innerHTML=bar._h=html;const c=held&&bar.querySelector('[aria-current]');if(c&&c.offsetParent)c.focus();}
  if(!_acn.wired)_acnWire();
}
function _acnBarHTML(L,own,id){
  const b=(to,name,on,cls)=>`<button type="button" class="${cls}" data-acn="${to}"${on?' aria-current="page"':''}>${_acnE(name)}</button>`,many=L.length>2;
  const tabs=own&&own.tabs.length>1?`<div class="acn-tabs" role="group" aria-label="${_acnE(own.name)}">${own.tabs.map(t=>b(t[0],t[1],t===_acnTab(own,id),'acn-tab')).join('')}</div>`:'';
  if(L.length===1)return`<div class="acn-row"><b class="acn-title">Accounts</b></div>${tabs}`;
  const home=many&&own&&own!==L[0]?`<button type="button" class="acn-home" data-acn="${L[0].tabs[0][0]}"><span aria-hidden="true">←</span> ${_acnE(L[0].name)}</button>`:'';
  return`<nav class="acn-row${many?' acn-many':''}" aria-label="Accounts"><b class="acn-title${home?' acn-off':''}">Accounts</b>${home}
    ${many?`<select id="acn-part" class="acn-pick" aria-label="Part of the accounts">${own?'':'<option value="" selected>Choose</option>'}${L.map(p=>`<option value="${p.tabs[0][0]}"${p===own?' selected':''}>${_acnE(p.name)}</option>`).join('')}</select>`:''}
    <div class="acn-parts">${L.map(p=>b(p.tabs[0][0],p.name,p===own,'acn-part')).join('')}</div></nav>${tabs}`;
}
function _acnWire(){
  _acn.wired=true;
  document.addEventListener('click',e=>{
    const x=e.target.closest&&e.target.closest('[data-acn],[data-acn-again]');if(!x)return;
    if(x.dataset.acn)window.showPage(x.dataset.acn);else if(x.dataset.acnAgain==='all')_ACN_BLOCKS.forEach(b=>_acnRead(b,b.k!=='store'));   // Master Accounts reads the store with it
    else _acnRead(_ACN_BLOCKS.find(b=>b.k===x.dataset.acnAgain),true);
  });
  document.addEventListener('change',e=>{if(e.target.id==='acn-part'&&e.target.value)window.showPage(e.target.value);});
  window.addEventListener('popstate',e=>{
    const to=_acnState(e.state);
    if(!to||!session||to===currentPage||!_acnPart(to)&&!_acnPart(currentPage)||JSON.stringify(history.state)!==JSON.stringify(e.state))return;   // the last: a screen has answered this Back already
    if(document.querySelector('.ma-modal-back,.acct-modal-back,dialog[open]')){history.pushState({acn:currentPage},'');return;}   // an open form is not lost
    window.showPage(to);
  });
}

/* ── Overview ── */
const _ACN_WHY='There is no total of all parts. A vendor payment does not say yet which cash or bank account it came from, and the Store drawer is a book of its own, kept by Raees. Adding them up would be wrong.';
const _acnRs=n=>(Math.round(n)<0?'-':'')+'Rs\u00a0'+maGroup(n);
/* read(again): asks the module to read, only what it does not hold. show(): null = still reading, else {rows:[[what, rupees, more]], none, notes}; it throws what could not be read. */
const _ACN_BLOCKS=[
  {k:'money',name:'Money',open:'Open Money',say:'Cash with Afnan and Ammar, and the bank. From Master Accounts.',
    read:async again=>{if(again||!maLoaded)await maLoad(again);},
    show(){
      if(!maLoaded)return null;
      if(_maCoreErrs().length)throw new Error('Master Accounts could not be read.');
      const c=_maCtx();
      return{rows:c.holders.filter(h=>!h.mirror&&(h.balance||h.active&&h.holderKind!=='wallet')).map(h=>[h.name.replace(' — ',' '),h.balance]),
        notes:[_maCollMissing()?'Not complete: the money collected from couriers could not be read.':'',c.docs.some(maIsOpening)?'':'No opening balance is recorded yet.']};
    }},
  {k:'vendors',name:'Vendors',open:'Open Vendors',say:'Printing, embroidery, sublimation and garment dye.',
    read:async again=>{
      if(_vnaPosBad()==='bad')await loadData();
      if(_vnaPosBad()==='wait')return;   // the app is still reading the POs and draws this page again after it
      if(_vnaPosOld())await _vnaReadPos();
      if(again||!vadData||Date.now()-_vna.at>_VNA_KEEP){await vadLoad();_vna.at=Date.now();}
      if(!vadData.gone)await vadGone();
    },
    show(){
      if(_vnaPosBad()==='bad')throw new Error('The POs could not be read, so this is not shown.');
      if(!vadData||!vadData.gone||_vnaPosBad())return null;
      if(!vacVendors(vadData.book).length)return{rows:[],none:'Not set up yet.'};
      const lines=vadLines(),acc=vendor=>vacAccount({lines,book:vadData.book,vendor,range:{from:'',to:''}}),a=acc(''),need=vacVendors(vadData.book).reduce((n,v)=>n+acc(v.no).needPrice,0);
      const D=_vadDue(),due=D.length,ask=need-D.filter(w=>!vadData.book.some(b=>b.no===w.id)).length;   // D: the bills that Vendors saves by itself when it opens. Overview writes nothing, it says so
      return{rows:[[a.balance<0?'Paid ahead, today':'Left to pay, today',Math.abs(a.balance)]],notes:[due?`Not in this figure yet: ${due} ${due===1?'bill':'bills'} that the app makes or corrects when you open Vendors.`:'',ask>0?`${ask} ${ask===1?'PO waits':'POs wait'} for a price.`:'']};
    }},
  {k:'fabric',name:'Fabric suppliers',open:'Open Fabric suppliers',say:'What we owe for fabric, and what the fabric in the house is worth.',
    read:async again=>{
      if(!_fspOwner()||_posLoadAt===null)return;
      while(_fsp.load)await new Promise(r=>setTimeout(r,200));
      if(_fsp.book)_fspCalc();
      if(again||!_fsp.C||_fspDue())await _fspOpen(again);
    },
    show(){
      if(!_fspOwner())return{rows:[],none:"This login can't see fabric costs."};
      const C=_fsp.C;
      if(!C){if(_fsp.fail)throw new Error(_fsp.fail);return null;}
      const L=fscSuppliers(_fsp.book).map(s=>fscBalance(_fsp.book,s.no)),ahead=L.reduce((n,x)=>n+Math.max(0,-x),0),w=C.worth.sum;
      return{rows:[L.length?['We owe, today',L.reduce((n,x)=>n+Math.max(0,x),0),ahead?_acnRs(ahead)+' is paid ahead to others':'']:0,['Fabric worth, today',w.worth,w.estimate?_acnRs(w.estimate)+' of it is an estimate':'']].filter(Boolean),
        notes:[L.length?'':'No supplier is set up yet.',w.none.rolls?`${w.none.rolls} ${w.none.rolls===1?'roll has':'rolls have'} no price and ${w.none.rolls===1?'is':'are'} not in the worth.`:'',_fsp.fail?'Could not refresh. These figures are older.':'']};
    }},
  {k:'store',name:'Store',open:'Open Store',say:"The store's own book, kept by Raees.",
    read:async again=>{
      await _acn.run.money;   // it reads the store too, for its drawer: never twice at once
      if((again||!_acctLoaded)&&!await _maWithin(loadAccountsData(again),12000))throw new Error('The store book did not answer. Check the internet.');
    },
    show(){
      if(!_acctLoaded)return null;
      if(_acctLoadErr)throw new Error('The store book could not be read.');
      _acctHideOutside();const b=_acctBalances();
      return{rows:[["Cash in Raees's drawer",b.cash],['MCB of the store',b.mcb],["Owed to the store's vendors",_acctTotalPayables()]]};
    }}
];
function acnRenderPage(m){
  if(!_acnCan(_acnMa)){m.innerHTML='<div class="empty">This page is for Afnan and Ammar.</div>';return;}
  if(!maGate())return;
  m.innerHTML=`<div id="acn" class="grvy-studio acn"><div class="acn-head"><div><h1>Overview</h1><p class="acn-mute">Each part with its own figures. Only Afnan and Ammar see this page.</p></div><button type="button" class="acn-btn" data-acn-again="all">Refresh</button></div>
    <div class="acn-grid">${_ACN_BLOCKS.map(b=>`<section class="acn-card" id="acn-b-${b.k}" aria-labelledby="acn-h-${b.k}"></section>`).join('')}</div><p class="acn-why">${_ACN_WHY}</p></div>`;
  _ACN_BLOCKS.forEach(b=>{_acnRead(b);});
}
async function _acnRead(b,again){
  if(_acn.busy[b.k])return _acn.run[b.k];
  _acn.busy[b.k]=true;_acn.fail[b.k]='';_acnPaint(b);
  await(_acn.run[b.k]=b.read(again).catch(e=>{_acn.fail[b.k]=_vnaWhy(e,'read');}));
  _acn.busy[b.k]=false;_acnPaint(b);
}
function _acnPaint(b){
  if(typeof currentPage==='undefined'||currentPage!=='accounts'||!document.getElementById('acn')||!_maMayPaint())return;
  const el=document.getElementById('acn-b-'+b.k),html=_acnBlockHTML(b);if(el&&el._h!==html)el.innerHTML=el._h=html;
}
function _acnBlockHTML(b){
  let x=null,fail=_acn.fail[b.k];
  if(!fail)try{x=b.show();}catch(e){if(!_acn.busy[b.k])fail=e.message;}
  const p=ACN_PARTS.find(p=>p.k===b.k),busy=_acn.busy[b.k];
  const body=fail?`<p class="acn-bad" role="alert"><b>Could not be read.</b> ${_acnE(fail)}</p><button type="button" class="acn-btn" data-acn-again="${b.k}">Try again</button>`
    :!x?'<p class="acn-mute" role="status">Reading</p><div class="acn-wait" aria-hidden="true"><i></i><i></i></div>'
    :(x.none?`<p>${_acnE(x.none)}</p>`:'')+(x.rows.length?`<dl class="acn-figs">${x.rows.map(([t,n,more])=>`<div><dt>${_acnE(t)}</dt><dd>${Number.isFinite(n)?_acnRs(n):'Not read'}${more?`<small>${_acnE(more)}</small>`:''}</dd></div>`).join('')}</dl>`:'')
      +(x.notes||[]).filter(Boolean).map(n=>`<p class="acn-mute acn-note">${_acnE(n)}</p>`).join('');
  return`<div class="acn-top"><div><h2 id="acn-h-${b.k}">${_acnE(b.name)}</h2><p class="acn-mute">${_acnE(b.say)}${x&&busy?' <span role="status">Reading again.</span>':''}</p></div><button type="button" class="acn-btn acn-main" data-acn="${p.tabs[0][0]}">${_acnE(b.open)}</button></div>${body}`;
}

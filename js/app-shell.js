/* The new menu, top bar and phone bar (kit screen 'Shell', task 07). OFF for everyone: it shows only for a person kitEnabled('Shell') lets in (js/kit-mount.js).
   Who may open what is NOT decided here. buildNav() (js/shared.js) draws today's menu exactly as before; this file hands its HTML to the kit, which groups it, and
   every entry of the new menu presses the entry buildNav() drew. Today's menu, top bar and phone bar stay in the page, hidden by body.kshell, and come back
   when the kit cannot load, throws or is switched off, and when the person taps "Switch to today's menu" (kept on this device).
   Reads the page only: no database read, no write. The two things kept on the device are the choice of menu and whether it is narrow. */
const SHL_TODAY_KEY='grvy_shell_today',SHL_RAIL_KEY='grvy_shell_rail';
let _shl=null;          // {host,subs,snap,json,denied,menuOpen,off} while the new menu is wanted; null = never started
let _shlOn=false;       // the new menu is on screen
const _shlGet=k=>{try{return localStorage.getItem(k)==='1';}catch(e){return false;}};
const _shlSet=(k,v)=>{try{if(v)localStorage.setItem(k,'1');else localStorage.removeItem(k);}catch(e){}};
const _shlEl=id=>document.getElementById(id);

/* What the phone's "More" button lists, without opening it: the opener runs with openMobSheet swapped for a moment. Umair's Log is only there. */
function _shlMore(){
  const b=_shlEl('mobnav-more'),m=b&&/window\.(open\w+)\(\)/.exec(b.getAttribute('onclick')||'');
  if(!m||typeof window[m[1]]!=='function')return[];
  const real=window.openMobSheet;let got=[];
  try{window.openMobSheet=(t,items)=>{got=items||[];};window[m[1]]();}catch(e){got=[];}finally{window.openMobSheet=real;}
  return got.map(i=>{
    const tab=/showFulfillTab\('([\w-]+)'\)/.exec(i.onClick||'');
    return{id:i.pageId||(tab?'fulfillment-'+tab[1]:''),label:String(i.label||''),onClick:i.onClick||''};
  }).filter(i=>i.id);
}
function _shlRead(){
  const side=_shlEl('sidebar'),bar=_shlEl('mob-nav'),bell=_shlEl('notif-bell-wrap'),n=_shlEl('notif-badge'),fab=_shlEl('bug-report-fab'),pic=document.querySelector('#topbar-avatar img');
  const page=String(typeof currentPage!=='undefined'&&currentPage||'');
  return{
    nav:side&&side.innerHTML.trim()?side.innerHTML:null,bar:bar?bar.innerHTML:'',more:_shlMore().map(i=>({id:i.id,label:i.label})),
    page,pageLabel:(typeof BUG_PAGE_NAMES!=='undefined'&&BUG_PAGE_NAMES[page])||'',
    user:{name:(_shlEl('user-name')||{}).textContent||(session&&session.name)||'',title:(_shlEl('user-title')||{}).textContent||'',photo:pic?pic.getAttribute('src'):''},
    bell:bell?(n&&n.style.display!=='none'?n.textContent.trim():''):null,
    bug:!!fab&&fab.style.display!=='none',
    lock:!!(session&&typeof lockEnabledFor==='function'&&lockEnabledFor(session.uid)),
    dark:document.documentElement.getAttribute('data-theme')==='dark',rail:_shlGet(SHL_RAIL_KEY),
    offline:navigator.onLine===false,
    update:!!(typeof _gvUpdServed!=='undefined'&&_gvUpdServed&&_gvUpdRunning&&_gvUpdServed.build!==_gvUpdRunning),
    denied:_shl.denied,menuOpen:_shl.menuOpen
  };
}
function _shlSync(){
  if(!_shl||!_shlOn)return;
  _shl.queued=false;
  document.body.classList.toggle('kshell-rail',_shlGet(SHL_RAIL_KEY));
  _shl.menuOpen=document.body.classList.contains('prs-menu');
  const s=_shlRead(),j=JSON.stringify(s);
  if(j===_shl.json)return;
  if(_shl.snap&&_shl.snap.page!==s.page&&typeof kitSwitchOff==='function')kitSwitchOff().then(off=>{if(off===true)_shlStop();}).catch(()=>{});   // the owners' off-switch reaches an open menu at the next page
  _shl.json=j;_shl.snap=s;_shl.subs.forEach(f=>f());
}
function _shlLater(){if(_shl&&_shlOn&&!_shl.queued){_shl.queued=true;Promise.resolve().then(_shlSync);}}

/* One press of a menu entry = one press of today's entry, hidden or not. A phone-only entry has none: it runs what today's More list runs. */
function _shlNav(id){
  const at=i=>{const n=_shlEl('nav-'+i);return n&&n.closest('#sidebar')?n:null;};
  _shl.denied='';_shlLater();
  if(!id){   // the name at the top left: the Dashboard, or the first page of an account without one
    const first=at('dashboard')||document.querySelector('#sidebar .nav-item[onclick]:not([id$="-toggle"])');
    if(first)first.click();return;
  }
  const n=at(id);if(n)return n.click();
  const x=_shlMore().find(i=>i.id===id);if(!x)return;
  if(!x.onClick)return window.showPage(x.id);
  const b=document.createElement('button');b.setAttribute('onclick',x.onClick);b.click();
}
const _shlActs={
  nav:_shlNav,
  bar:id=>{_shl.denied='';const b=_shlEl('mobnav-'+id);if(b)b.click();},
  bell:()=>window.toggleNotifPanel(),
  bug:()=>window.openBugReportModal(),
  theme:()=>window.profileSetTheme(document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark'),
  lock:()=>{if(session&&lockEnabledFor(session.uid))_lockShow(session,null);},
  password:()=>window.openChangePasswordModal(),
  profile:()=>window.showPage('profile'),
  signOut:()=>window.doLogout(),
  today:()=>{_shlSet(SHL_TODAY_KEY,true);_shlStop();},
  rail:v=>{_shlSet(SHL_RAIL_KEY,v);_shlSync();},
  menuClosed:()=>{if(typeof _prsMenu==='function')_prsMenu(false);},
  dismissDenied:()=>{_shl.denied='';_shlSync();},
  visible:()=>!!(_shlOn&&_shl.host.getClientRects().length&&!document.documentElement.classList.contains('app-locked'))
};
/* An account that is kept to a few pages is sent to its own page when it asks for another one (showPage, unchanged). Today nothing says so; the new menu does. */
const _SHL_SCOPED=['fulfillment','creator_content_ops_lead','denim_partner','designer','csr_lead'];
function _shlWatchDenied(){
  if(_shl.wrapped)return;_shl.wrapped=true;
  const today=window.showPage;
  window.showPage=function(id){
    const r=today.apply(this,arguments);
    Promise.resolve(r).then(()=>{
      if(!_shlOn||!session||_SHL_SCOPED.indexOf(session.role)<0||currentPage===id)return;
      if(id==='creative-hub'||id==='my-work'||(typeof qcdAliasTab==='function'&&qcdAliasTab(id)))return;   // one page under two names
      const name=BUG_PAGE_NAMES[id];if(!name)return;
      _shl.denied=name;_shlSync();
    }).catch(()=>{});
    return r;
  };
}

function _shlShow(){
  _shlOn=true;_shl.json='';_shlNote('');
  document.body.classList.add('kshell');
  _shlSync();
}
function _shlStop(){
  if(!_shl)return;
  _shlOn=false;document.body.classList.remove('kshell','kshell-rail');
  if(typeof kitUnmount==='function')kitUnmount(_shl.host);
  _shlNote(_shlGet(SHL_TODAY_KEY)?'back':'');
}
/* A line in today's menu: the way back to the new one, or that it did not load. Also on a phone, which has no side menu: a button in a bar without "More", a row in the More list. */
function _shlNote(kind){
  const old=_shlEl('kshell-note');if(old)old.remove();
  const ob=_shlEl('mobnav-newmenu');if(ob){ob.remove();const mb=_shlEl('mob-nav');mb.className=_shl.barClass;mb.style.gridTemplateColumns=_shl.barCols;}
  _shl.note=kind;
  const side=_shlEl('sidebar');if(!kind||!side)return;
  const d=document.createElement('div');d.id='kshell-note';d.setAttribute('role','status');
  d.innerHTML=kind==='failed'
    ?"<span>The new menu did not load. Today's menu is showing, so nothing is lost.</span><button type=\"button\" class=\"btn-sm btn-outline\" onclick=\"window.shellNew()\">Try again</button>"
    :'<button type="button" class="btn-sm btn-outline" onclick="window.shellNew()">Switch to the new menu</button>';
  if(kind==='failed')side.insertBefore(d,side.firstChild);else side.appendChild(d);
  const mob=_shlEl('mob-nav');
  if(kind==='back'&&mob&&mob.innerHTML&&!_shlEl('mobnav-more')){
    _shl.barClass=mob.className;_shl.barCols=mob.style.gridTemplateColumns;
    mob.insertAdjacentHTML('beforeend',_mobNavBtn('newmenu','list','New menu','window.shellNew()'));
    const n=mob.querySelectorAll('.mob-nav-btn').length;mob.className=n<5?'cols-'+n:'';mob.style.gridTemplateColumns=n>5?'repeat('+n+',1fr)':'';
  }
}
window.shellNew=function(){_shlSet(SHL_TODAY_KEY,false);if(typeof closeMobSheet==='function')window.closeMobSheet();shellStart();};
function _shlMount(){
  const fell=()=>{
    _shlOn=false;document.body.classList.remove('kshell','kshell-rail');
    // switched off by the owners = today's menu, no message; anything else says so and offers Try again
    kitSwitchOff().then(off=>_shlNote(off===true?'':'failed')).catch(()=>_shlNote('failed'));
  };
  _shl.json='';_shl.snap=_shlRead();
  const store={get:()=>_shl.snap,subscribe:f=>{_shl.subs.add(f);return()=>_shl.subs.delete(f);}};
  return kitMount(_shl.host,'Shell',{store,actions:_shlActs},fell,'Shell').then(ok=>{if(ok)_shlShow();return ok;});
}
/* Called once by startApp, right after buildNav(). Off = one check and nothing else. */
function shellStart(){
  try{
    if(typeof kitEnabled!=='function'||!kitEnabled('Shell'))return Promise.resolve(false);
    if(!_shl){
      const app=_shlEl('scr-app');if(!app)return Promise.resolve(false);
      const host=document.createElement('div');host.id='kit-shell';app.insertBefore(host,app.firstChild);
      _shl={host,subs:new Set(),snap:null,json:'',denied:'',menuOpen:false,queued:false,wrapped:false,note:''};
      const see=new MutationObserver(_shlLater),all={subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','style','src']};
      ['sidebar','mob-nav','bug-report-fab'].forEach(id=>{const n=_shlEl(id);if(n)see.observe(n,all);});
      const u=document.querySelector('.topbar-user');if(u)see.observe(u,all);
      see.observe(document.body,{attributes:true,attributeFilter:['class']});
      see.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
      window.addEventListener('online',_shlLater);window.addEventListener('offline',_shlLater);
      setInterval(_shlLater,15000);   // a new version is noticed by js/shared.js; this only shows it
      const sheet=window.openMobSheet;   // phone, today's menu chosen: the way back sits in the More list
      window.openMobSheet=function(t,items){return sheet.call(this,t,_shl.note==='back'&&t==='More'?items.concat([{iconName:'list',label:'Switch to the new menu',onClick:'window.shellNew()'}]):items);};
      _shlWatchDenied();
    }
    if(_shlGet(SHL_TODAY_KEY)){_shlNote('back');return Promise.resolve(false);}
    return _shlMount();
  }catch(e){console.error('[shell]',e);return Promise.resolve(false);}
}

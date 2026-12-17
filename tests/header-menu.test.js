/* Header chip and menu (js/header-menu.js + the static markup in index.html). */
'use strict';
const {suite}=require('./harness');
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const ROOT=path.join(__dirname,'..');

// A very small DOM: just the ids the menu touches.
function build(over){
  over=over||{};
  const listeners={};
  const els={};
  let active=null;
  const mk=(id,extra)=>{
    const e=Object.assign({id,hidden:false,_a:{},_txt:'',_html:'',
      setAttribute(k,v){this._a[k]=String(v);},getAttribute(k){return k in this._a?this._a[k]:null;},
      focus(){active=this;},contains(n){return n===this||(this._kids||[]).indexOf(n)>=0;},
      set textContent(v){this._txt=String(v);},get textContent(){return this._txt;},
      set innerHTML(v){this._html=String(v);},get innerHTML(){return this._html;},
      scrollIntoView(){}},extra||{});
    els[id]=e;return e;
  };
  const items=['profile','team','notifications','signout'].map(k=>{const e=mk('item-'+k,{role:'menuitem',_k:k});return e;});
  const menu=mk('hdr-menu',{hidden:true,querySelectorAll:()=>items,_kids:items});
  const chip=mk('hdr-chip');chip._a['aria-expanded']='false';
  const wrap=mk('hdr-wrap',{_kids:[chip,menu].concat(items)});
  ['user-name','user-title','user-dept','hdr-badge','hdr-menu-name','hdr-menu-sub','prof-team'].forEach(i=>mk(i));
  els['user-dept'].hidden=true;els['hdr-badge'].hidden=true;
  const calls=[];
  const ctx={console,setTimeout:(fn)=>{calls.push(['timeout']);return 1;},
    document:{getElementById:id=>els[id]||null,addEventListener(t,fn){(listeners[t]=listeners[t]||[]).push(fn);},get activeElement(){return active;}},
    session:over.session===undefined?{uid:'u1',u:'zed',name:'Zed Khan',title:'Operator'}:over.session,
    allEmployees:over.employees||[],hrmDataLoaded:over.loaded===undefined?true:over.loaded,
    profileFor:over.profileFor};
  ctx.window=ctx;
  ctx.showPage=p=>calls.push(['showPage',p]);
  ctx.doLogout=()=>calls.push(['doLogout']);
  ctx.toggleNotifPanel=()=>calls.push(['notif']);
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/grade-badge.js'),'utf8'),ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/header-menu.js'),'utf8'),ctx,{filename:'header-menu.js'});
  const fire=(type,e)=>{(listeners[type]||[]).forEach(fn=>fn(e));};
  return{ctx,els,items,menu,chip,wrap,calls,listeners,fire,active:()=>active};
}

module.exports=async function(){
  const s=suite('header-menu');
  const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');

  s.section('the header markup');
  const top=html.slice(html.indexOf('<div class="topbar-user">'),html.indexOf('<div class="app-body">'));
  s.ok('Change password is no longer in the header',!/Change password|openChangePasswordModal/.test(top));
  s.ok('the old inline Sign out button is gone',top.indexOf('btn-logout')<0);
  s.ok('the chip is a button with aria-haspopup, aria-expanded and aria-controls',/<button[^>]*id="hdr-chip"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*aria-controls="hdr-menu"/.test(top));
  s.ok('the menu starts hidden',/id="hdr-menu"[^>]*\shidden>/.test(top));
  const order=['My Profile','My Team','Notifications','Sign out'].map(t=>top.indexOf('>'+t+'<'));
  s.ok('items are in order, Sign out last',order.every(i=>i>0)&&order.join()===order.slice().sort((a,b)=>a-b).join());
  s.ok('a divider sits before Sign out',top.indexOf('role="separator"')>0&&top.indexOf('role="separator"')<top.indexOf('>Sign out<'));
  s.ok('Sign out has its own red class',/class="hdr-item hdr-signout"/.test(top));
  s.ok('every item is a real <button> menuitem',(top.match(/<button type="button" class="hdr-item[^"]*" role="menuitem"/g)||[]).length===4);
  const css=fs.readFileSync(path.join(ROOT,'css/main.css'),'utf8');
  s.ok('menu items are at least 44px tall',/\.hdr-item\{[^}]*min-height:44px/.test(css));
  s.ok('Sign out takes the urgent colour',/\.hdr-signout\{[^}]*color:var\(--accent-urgent\)/.test(css));
  s.ok('nothing hides Sign out on a phone any more',!/\.topbar-user \.btn-logout\{display:none\}/.test(css));
  s.ok('the Security card carries Change password',/id="prof-chpw" onclick="window\.openChangePasswordModal\(\)">Change password</.test(fs.readFileSync(path.join(ROOT,'js/profile.js'),'utf8')));

  s.section('open, toggle, close');
  let t=build();
  s.eq('starts closed',t.ctx.hdrMenuIsOpen(),false);
  t.ctx.hdrMenuToggle({stopPropagation(){}});
  s.eq('a click on the chip opens it',t.ctx.hdrMenuIsOpen(),true);
  s.eq('aria-expanded follows',t.chip.getAttribute('aria-expanded'),'true');
  t.ctx.hdrMenuToggle({stopPropagation(){}});
  s.eq('a second click closes it',t.ctx.hdrMenuIsOpen(),false);
  s.eq('aria-expanded follows back',t.chip.getAttribute('aria-expanded'),'false');

  s.section('outside click and Escape');
  t=build();t.ctx.hdrMenuOpen(false);
  t.fire('click',{target:{}});
  s.eq('a click elsewhere closes it',t.ctx.hdrMenuIsOpen(),false);
  t.ctx.hdrMenuOpen(false);
  t.fire('click',{target:t.items[0]});
  s.eq('a click inside the wrap does not close it by itself',t.ctx.hdrMenuIsOpen(),true);
  let pd=false;
  t.items[1].focus();
  t.fire('keydown',{key:'Escape',target:t.items[1],preventDefault(){pd=true;}});
  s.eq('Escape closes it',t.ctx.hdrMenuIsOpen(),false);
  s.eq('and hands the focus back to the chip',t.active(),t.chip);
  s.eq('Escape was consumed',pd,true);
  t.fire('keydown',{key:'Escape',target:t.chip,preventDefault(){}});
  s.eq('Escape with it closed does nothing',t.ctx.hdrMenuIsOpen(),false);

  s.section('keyboard');
  t=build();
  t.chip.focus();
  t.fire('keydown',{key:'ArrowDown',target:t.chip,preventDefault(){}});
  s.eq('ArrowDown on the chip opens it and lands on the first item',t.ctx.hdrMenuIsOpen()&&t.active()===t.items[0],true);
  t.fire('keydown',{key:'ArrowDown',target:t.items[0],preventDefault(){}});
  s.eq('ArrowDown moves on',t.active(),t.items[1]);
  t.fire('keydown',{key:'ArrowUp',target:t.items[1],preventDefault(){}});
  t.fire('keydown',{key:'ArrowUp',target:t.items[0],preventDefault(){}});
  s.eq('ArrowUp wraps from the first to Sign out',t.active(),t.items[3]);
  t.fire('keydown',{key:'ArrowDown',target:t.items[3],preventDefault(){}});
  s.eq('ArrowDown wraps back to the first',t.active(),t.items[0]);
  t.fire('keydown',{key:'End',target:t.items[0],preventDefault(){}});
  s.eq('End goes to the last',t.active(),t.items[3]);
  t.fire('keydown',{key:'Home',target:t.items[3],preventDefault(){}});
  s.eq('Home goes to the first',t.active(),t.items[0]);
  t.fire('keydown',{key:'Tab',target:t.items[0],preventDefault(){}});
  s.eq('Tab closes the menu and does not trap the focus',t.ctx.hdrMenuIsOpen(),false);

  s.section('what each item does');
  t=build();t.ctx.hdrMenuOpen(false);t.ctx.hdrMenuGo('profile');
  s.ok('My Profile closes the menu and opens the profile page',!t.ctx.hdrMenuIsOpen()&&JSON.stringify(t.calls)===JSON.stringify([['showPage','profile']]));
  t=build();t.ctx.hdrMenuOpen(false);t.ctx.hdrMenuGo('team');
  s.ok('My Team opens the profile page too (its team section)',t.calls[0]&&t.calls[0][0]==='showPage'&&t.calls[0][1]==='profile'&&!t.ctx.hdrMenuIsOpen());
  t=build();t.ctx.hdrMenuOpen(false);t.ctx.hdrMenuGo('notifications');
  s.ok('Notifications uses the existing panel hook',JSON.stringify(t.calls)===JSON.stringify([['notif']])&&!t.ctx.hdrMenuIsOpen());
  t=build();t.ctx.hdrMenuOpen(false);t.ctx.hdrMenuGo('signout');
  s.ok('Sign out calls doLogout, once, and closes the menu',JSON.stringify(t.calls)===JSON.stringify([['doLogout']])&&!t.ctx.hdrMenuIsOpen());
  const authSrc=fs.readFileSync(path.join(ROOT,'js/auth.js'),'utf8');
  s.ok('doLogout and _authLeave are untouched (still defined in auth.js)',/window\.doLogout=function\(\)\{return _authLeave\(/.test(authSrc));

  s.section('the chip: name, title, department, grade');
  const E=(o)=>Object.assign({username:'zed',status:'active',department:'Stitching',paygrade:'P3'},o);
  t=build({employees:[E()]});t.ctx.hdrChipRefresh();
  s.eq('name',t.els['user-name'].textContent,'Zed Khan');
  s.eq('title',t.els['user-title'].textContent,'Operator');
  s.eq('department from the employee row',t.els['user-dept'].textContent,'Stitching');
  s.eq('department line is shown',t.els['user-dept'].hidden,false);
  s.ok('a Gold badge is drawn',t.els['hdr-badge'].innerHTML.indexOf('gb-t3')>=0&&t.els['hdr-badge'].hidden===false);
  s.ok('the chip says the grade to a screen reader',/Gold \(P3\)/.test(t.chip.getAttribute('aria-label')));
  s.eq('the menu header repeats name',t.els['hdr-menu-name'].textContent,'Zed Khan');
  s.eq('and title with department',t.els['hdr-menu-sub'].textContent,'Operator \u00b7 Stitching');

  t=build({employees:[E({status:'inactive',paygrade:'P5',department:'Old'}),E({paygrade:'P2'})]});t.ctx.hdrChipRefresh();
  s.ok('an inactive duplicate is never used, the active row is',t.els['hdr-badge'].innerHTML.indexOf('gb-t2')>=0&&t.els['user-dept'].textContent==='Stitching');
  t=build({employees:[E({status:'inactive'}),E({status:'inactive',username:'zed'})]});t.ctx.hdrChipRefresh();
  s.ok('only inactive rows: no badge, no error',t.els['hdr-badge'].innerHTML===''&&t.els['hdr-badge'].hidden===true);
  t=build({employees:[E({paygrade:''})]});t.ctx.hdrChipRefresh();
  s.ok('active row with no paygrade: no badge',t.els['hdr-badge'].innerHTML==='');
  t=build({employees:[E({paygrade:'Senior'})]});t.ctx.hdrChipRefresh();
  s.ok('a paygrade that is not P1 to P5: no badge',t.els['hdr-badge'].innerHTML==='');
  t=build({employees:[E({username:'someone-else',paygrade:'P5'})]});t.ctx.hdrChipRefresh();
  s.ok('another person\u2019s row is never read for the badge',t.els['hdr-badge'].innerHTML===''&&t.els['user-dept'].textContent==='');
  t=build({employees:[]});t.ctx.hdrChipRefresh();
  s.ok('no employees at all: no badge, no department, name still shown',t.els['hdr-badge'].innerHTML===''&&t.els['user-dept'].hidden===true&&t.els['user-name'].textContent==='Zed Khan');
  t=build({employees:[E({department:''})],profileFor:()=>({department:'Warehouse'})});t.ctx.hdrChipRefresh();
  s.eq('department falls back to the profile',t.els['user-dept'].textContent,'Warehouse');
  t=build({employees:[E({department:'Stitching'})],profileFor:()=>({department:'Warehouse'})});t.ctx.hdrChipRefresh();
  s.eq('the employee row wins over the profile',t.els['user-dept'].textContent,'Stitching');

  s.section('typed text never becomes markup');
  t=build({session:{uid:'u1',u:'zed',name:'<img src=x onerror=alert(1)>',title:'<b>Boss</b>'},employees:[E({department:'<i>x</i>'})]});t.ctx.hdrChipRefresh();
  s.ok('name, title and department are stored as text',t.els['user-name'].textContent==='<img src=x onerror=alert(1)>'&&t.els['user-title'].textContent==='<b>Boss</b>'&&t.els['user-dept'].textContent==='<i>x</i>');
  s.ok('and none of them reaches an innerHTML',t.els['user-name'].innerHTML===''&&t.els['user-title'].innerHTML===''&&t.els['user-dept'].innerHTML==='');
  const src=fs.readFileSync(path.join(ROOT,'js/header-menu.js'),'utf8');
  s.eq('the only innerHTML write in the file is the badge',(src.match(/\.innerHTML\s*=/g)||[]).length,1);
  s.ok('and it is gradeBadgeHTML',/b\.innerHTML=g&&window\.gradeBadgeHTML/.test(src));
  t=build({session:null});t.ctx.hdrChipRefresh();
  s.ok('no session: nothing throws',true);
  return s;
};

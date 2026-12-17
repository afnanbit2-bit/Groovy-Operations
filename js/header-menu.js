/* ─────────────────────────────────────────────────────────────────────────
   Header chip and menu (My Profile v2, Phase 1, 17 Dec 2026).

   The top-right of the app is ONE button (the chip: photo, name, grade
   badge, title, department) that opens a small menu: My Profile, My Team,
   Notifications, then Sign out last. It replaces the avatar button and the
   two inline buttons "Change password" and "Sign out" (the latter were
   hidden on phones, so nobody on a phone could sign out from the header).
   Change password now lives in My Profile > Security.

   Markup is static in index.html (#hdr-wrap, #hdr-chip, #hdr-menu). This
   file only fills it and runs it. Anything a person typed (name, title,
   department) goes in with textContent, never into an HTML string; the one
   innerHTML use is gradeBadgeHTML, whose output is fixed markup.

   Grade source: the viewer's OWN active employee row only. This file never
   reads another person's grade, and nothing here shows one.
   ───────────────────────────────────────────────────────────────────────── */
(function(){
  'use strict';
  var _wired=false,_retry=0,_retryTimer=null;

  function _el(id){return document.getElementById(id);}
  function _isActive(e){return !!e&&e.status!=='inactive';}

  // The signed-in person's employee row. The live collection holds many
  // inactive duplicates per username, so an inactive row is never picked
  // (no active row = null = no badge, no error), and among several active
  // rows the one that carries a paygrade wins.
  function hdrMyEmployee(){
    try{
      if(typeof session==='undefined'||!session||!session.u)return null;
      if(typeof allEmployees==='undefined'||!Array.isArray(allEmployees))return null;
      var rows=allEmployees.filter(function(e){return e&&e.username===session.u&&_isActive(e);});
      if(!rows.length)return null;
      for(var i=0;i<rows.length;i++){if(window.gradeNumber&&window.gradeNumber(rows[i].paygrade))return rows[i];}
      return rows[0];
    }catch(_){return null;}
  }
  function hdrMyGrade(){
    var e=hdrMyEmployee();
    return e&&window.gradeNumber&&window.gradeNumber(e.paygrade)?('P'+window.gradeNumber(e.paygrade)):'';
  }
  // Department line: the active employee row, else the person's own profile, else nothing.
  function hdrMyDepartment(){
    var e=hdrMyEmployee();
    var d=e&&typeof e.department==='string'?e.department.trim():'';
    if(d)return d;
    try{
      if(typeof profileFor==='function'&&typeof session!=='undefined'&&session){
        var p=profileFor(session.uid);
        d=p&&typeof p.department==='string'?p.department.trim():'';
      }
    }catch(_){d='';}
    return d||'';
  }

  function _setText(id,t){var n=_el(id);if(n)n.textContent=t||'';}

  function hdrChipRefresh(){
    if(typeof session==='undefined'||!session||typeof document==='undefined')return;
    _setText('user-name',session.name);
    _setText('user-title',session.title);
    var dept=hdrMyDepartment();
    _setText('user-dept',dept);
    var dn=_el('user-dept');if(dn)dn.hidden=!dept;
    var g=hdrMyGrade();
    var b=_el('hdr-badge');
    if(b){
      b.innerHTML=g&&window.gradeBadgeHTML?window.gradeBadgeHTML(g,20):'';
      b.hidden=!b.innerHTML;
    }
    _setText('hdr-menu-name',session.name);
    _setText('hdr-menu-sub',[session.title,dept].filter(Boolean).join(' · '));
    var chip=_el('hdr-chip');
    if(chip)chip.setAttribute('aria-label','Account menu for '+(session.name||'you')+(g&&window.gradeLabel?', grade '+window.gradeLabel(g)+' ('+g+')':''));
    // Employee data arrives after sign-in; look again for a while, then stop.
    var loaded=typeof hrmDataLoaded!=='undefined'&&hrmDataLoaded;
    if(!loaded&&_retry<40&&!_retryTimer&&typeof setTimeout==='function'){
      _retry++;
      _retryTimer=setTimeout(function(){_retryTimer=null;hdrChipRefresh();},1500);
    }
  }

  function _items(){
    var m=_el('hdr-menu');
    if(!m||!m.querySelectorAll)return[];
    return Array.prototype.slice.call(m.querySelectorAll('[role="menuitem"]'));
  }
  function hdrMenuIsOpen(){var m=_el('hdr-menu');return !!m&&!m.hidden;}
  function hdrMenuOpen(focusFirst){
    var m=_el('hdr-menu'),c=_el('hdr-chip');
    if(!m||!c)return;
    m.hidden=false;
    c.setAttribute('aria-expanded','true');
    if(focusFirst){var it=_items();if(it[0])it[0].focus();}
  }
  function hdrMenuClose(returnFocus){
    var m=_el('hdr-menu'),c=_el('hdr-chip');
    if(!m||!c)return;
    var was=!m.hidden;
    m.hidden=true;
    c.setAttribute('aria-expanded','false');
    if(was&&returnFocus&&c.focus)c.focus();
  }
  function hdrMenuToggle(ev){
    if(ev&&ev.stopPropagation)ev.stopPropagation();
    if(hdrMenuIsOpen())hdrMenuClose(false);else hdrMenuOpen(false);
  }
  // Pick an item: close first, then act, so a page change never leaves the menu hanging open.
  function hdrMenuGo(what){
    hdrMenuClose(false);
    if(what==='profile'){window.showPage('profile');}
    else if(what==='team'){
      window.showPage('profile');
      setTimeout(function(){var t=_el('prof-team');if(t&&t.scrollIntoView)t.scrollIntoView({block:'start'});},120);
    }
    else if(what==='notifications'){if(typeof window.toggleNotifPanel==='function')window.toggleNotifPanel();}
    else if(what==='signout'){window.doLogout();}
  }
  function hdrMenuKeydown(e){
    var k=e&&e.key;
    var chip=_el('hdr-chip');
    var onChip=!!chip&&e.target===chip;
    if(!hdrMenuIsOpen()){
      if(onChip&&(k==='ArrowDown'||k==='ArrowUp')){if(e.preventDefault)e.preventDefault();hdrMenuOpen(true);}
      return;
    }
    if(k==='Escape'){if(e.preventDefault)e.preventDefault();hdrMenuClose(true);return;}
    var it=_items();
    if(!it.length)return;
    var cur=-1;
    for(var i=0;i<it.length;i++){if(it[i]===e.target||(typeof document!=='undefined'&&document.activeElement===it[i]))cur=i;}
    var next=null;
    if(k==='ArrowDown')next=cur<0?0:(cur+1)%it.length;
    else if(k==='ArrowUp')next=cur<0?it.length-1:(cur-1+it.length)%it.length;
    else if(k==='Home')next=0;
    else if(k==='End')next=it.length-1;
    if(next!==null){if(e.preventDefault)e.preventDefault();it[next].focus();}
    else if(k==='Tab'){hdrMenuClose(false);}   // leave the menu with the focus, do not trap it
  }
  function _outside(e){
    if(!hdrMenuIsOpen())return;
    var w=_el('hdr-wrap'),t=e&&e.target;
    if(w&&t&&w.contains&&w.contains(t))return;
    hdrMenuClose(false);
  }
  function hdrMenuWire(){
    if(_wired||typeof document==='undefined')return;
    _wired=true;
    document.addEventListener('click',_outside);
    document.addEventListener('keydown',hdrMenuKeydown);
  }
  hdrMenuWire();

  window.hdrMyEmployee=hdrMyEmployee;
  window.hdrMyGrade=hdrMyGrade;
  window.hdrMyDepartment=hdrMyDepartment;
  window.hdrChipRefresh=hdrChipRefresh;
  window.hdrMenuIsOpen=hdrMenuIsOpen;
  window.hdrMenuOpen=hdrMenuOpen;
  window.hdrMenuClose=hdrMenuClose;
  window.hdrMenuToggle=hdrMenuToggle;
  window.hdrMenuGo=hdrMenuGo;
  window.hdrMenuKeydown=hdrMenuKeydown;
})();

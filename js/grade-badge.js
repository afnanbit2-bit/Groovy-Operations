/* ─────────────────────────────────────────────────────────────────────────
   Grade badge (My Profile v2, Phase 1, 17 Dec 2026).

   window.gradeBadgeHTML(grade, size)  -> an HTML string, or '' for anything
                                          that is not P1..P5 / 1..5.
   window.gradeLabel(grade)            -> 'Silver' | 'Bronze' | 'Gold' |
                                          'Purple' | 'Chrome', or ''.
   window.gradeNumber(grade)           -> 1..5, or 0.

   Option A shield, chevron count = grade number. P1 silver, P2 bronze,
   P3 gold, P4 purple with an animated glowing ring, P5 liquid chrome with
   an icy cyan-blue halo that reads on light and dark. Art is original,
   from the badge mock (badge-mock/index.html), ids prefixed gb-.

   No dependencies. Every gradient and symbol lives in ONE hidden <svg>
   (#gb-defs) injected once into <body>, so a page can hold any number of
   badges and no id is ever repeated; a badge's own markup carries no id.
   Centring (18 Dec 2026): the shield art spans y 5..97 (P5 3..99 with its
   stroke) of the 100 box, so its ink centre sat 1 unit low; every symbol is
   drawn inside translate(0 -1), which puts the shield's bounding box on the
   centre of the .gb square. Layers (svg, P4 ring, P5 halos) are inset:0
   siblings of one square box, so they are concentric by construction.
   The string holds only fixed markup and a clamped integer size, so it is
   safe to put in innerHTML. CSS is the .gb-* block in css/main.css.
   ───────────────────────────────────────────────────────────────────────── */
(function(){
  'use strict';
  var _TIERS={
    1:{cls:'gb-t1',name:'Silver'},
    2:{cls:'gb-t2',name:'Bronze'},
    3:{cls:'gb-t3',name:'Gold'},
    4:{cls:'gb-t4',name:'Purple'},
    5:{cls:'gb-t5',name:'Chrome'}
  };
  var _DEFS='<linearGradient id="gb-g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fafbfc"/><stop offset=".5" stop-color="#c3c9d0"/><stop offset="1" stop-color="#7e8691"/></linearGradient><linearGradient id="gb-g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4c9a0"/><stop offset=".5" stop-color="#c07a3e"/><stop offset="1" stop-color="#74401a"/></linearGradient><linearGradient id="gb-g3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#ebbb25"/><stop offset="1" stop-color="#a06f05"/></linearGradient><linearGradient id="gb-g4" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e4ccff"/><stop offset=".5" stop-color="#9a4bff"/><stop offset="1" stop-color="#4b1596"/></linearGradient><symbol id="gb-a1" viewBox="0 0 100 100"><g transform="translate(0 -1)"><path d="M50 5 L89 17 V50 C89 75 72 89 50 97 C28 89 11 75 11 50 V17 Z" fill="url(#gb-g1)" stroke="#5d646e" stroke-width="2.5" stroke-linejoin="round"/><path d="M50 12 L82 22 V50 C82 70 68 82 50 89 C32 82 18 70 18 50 V22 Z" fill="rgba(0,0,0,.13)" stroke="rgba(255,255,255,.45)" stroke-width="1.2"/><path d="M50 5 L11 17 V50 C11 75 28 89 50 97 Z" fill="rgba(255,255,255,.2)"/><path d="M35 57 L50 47 L65 57" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/></g></symbol><symbol id="gb-a2" viewBox="0 0 100 100"><g transform="translate(0 -1)"><path d="M50 5 L89 17 V50 C89 75 72 89 50 97 C28 89 11 75 11 50 V17 Z" fill="url(#gb-g2)" stroke="#5a2f10" stroke-width="2.5" stroke-linejoin="round"/><path d="M50 12 L82 22 V50 C82 70 68 82 50 89 C32 82 18 70 18 50 V22 Z" fill="rgba(0,0,0,.13)" stroke="rgba(255,255,255,.45)" stroke-width="1.2"/><path d="M50 5 L11 17 V50 C11 75 28 89 50 97 Z" fill="rgba(255,255,255,.2)"/><path d="M35 51.5 L50 41.5 L65 51.5" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M35 62.5 L50 52.5 L65 62.5" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/></g></symbol><symbol id="gb-a3" viewBox="0 0 100 100"><g transform="translate(0 -1)"><path d="M50 5 L89 17 V50 C89 75 72 89 50 97 C28 89 11 75 11 50 V17 Z" fill="url(#gb-g3)" stroke="#7a5200" stroke-width="2.5" stroke-linejoin="round"/><path d="M50 12 L82 22 V50 C82 70 68 82 50 89 C32 82 18 70 18 50 V22 Z" fill="rgba(0,0,0,.13)" stroke="rgba(255,255,255,.45)" stroke-width="1.2"/><path d="M50 5 L11 17 V50 C11 75 28 89 50 97 Z" fill="rgba(255,255,255,.2)"/><path d="M35 46 L50 36 L65 46" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M35 57 L50 47 L65 57" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M35 68 L50 58 L65 68" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/></g></symbol><symbol id="gb-a4" viewBox="0 0 100 100"><g transform="translate(0 -1)"><path d="M50 5 L89 17 V50 C89 75 72 89 50 97 C28 89 11 75 11 50 V17 Z" fill="url(#gb-g4)" stroke="#2e0a66" stroke-width="2.5" stroke-linejoin="round"/><path d="M50 12 L82 22 V50 C82 70 68 82 50 89 C32 82 18 70 18 50 V22 Z" fill="rgba(0,0,0,.13)" stroke="rgba(255,255,255,.45)" stroke-width="1.2"/><path d="M50 5 L11 17 V50 C11 75 28 89 50 97 Z" fill="rgba(255,255,255,.2)"/><path d="M35 40.5 L50 30.5 L65 40.5" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M35 51.5 L50 41.5 L65 51.5" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M35 62.5 L50 52.5 L65 62.5" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M35 73.5 L50 63.5 L65 73.5" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/></g></symbol><linearGradient id="gb-lqFace" x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#eef7ff"/><stop offset="1" stop-color="#bddcf8"/></linearGradient><radialGradient id="gb-lqHi" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><radialGradient id="gb-lqLow" cx=".5" cy="1.02" r=".75"><stop offset="0" stop-color="#6cb6fb" stop-opacity=".7"/><stop offset="1" stop-color="#6cb6fb" stop-opacity="0"/></radialGradient><linearGradient id="gb-lqEdge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fc4ff"/><stop offset=".5" stop-color="#1f6fd1"/><stop offset="1" stop-color="#4a9cf0"/></linearGradient><linearGradient id="gb-lqCont" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2c82e2"/><stop offset=".55" stop-color="#0e4fa6"/><stop offset="1" stop-color="#2a78d6"/></linearGradient><linearGradient id="gb-lqSpec" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity=".35"/></linearGradient><linearGradient id="gb-lqChevF" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#dcedff"/><stop offset="1" stop-color="#a6d1fa"/></linearGradient><linearGradient id="gb-lqSw" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><filter id="gb-lqB2" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.1"/></filter><filter id="gb-lqB1" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation=".7"/></filter><filter id="gb-lqGrain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7" result="n"/><feColorMatrix type="matrix" values="0 0 0 0 .1  0 0 0 0 .35  0 0 0 0 .7  0 0 0 1.6 -.55"/></filter><clipPath id="gb-lqClipB"><path d="M50 12 C58 16 72 22 83 22 V50 C83 71 69 83 50 91 C31 83 17 71 17 50 V22 C28 22 42 16 50 12 Z"/></clipPath><clipPath id="gb-lqClipR"><path d="M50 3 C59 8 76 14 91 14 V50 C91 77 73 92 50 99 C27 92 9 77 9 50 V14 C24 14 41 8 50 3 Z"/></clipPath><g id="gb-lqChev"><path d="M37 8 L50 0 L63 8" transform="translate(0 1.1)" fill="none" stroke="#0f4fa8" stroke-opacity=".4" stroke-width="7.4" stroke-linecap="round" stroke-linejoin="round" filter="url(#gb-lqB1)"/><path d="M37 8 L50 0 L63 8" fill="none" stroke="url(#gb-lqEdge)" stroke-width="7.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M37 8 L50 0 L63 8" fill="none" stroke="url(#gb-lqChevF)" stroke-width="4.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M37 8 L50 0 L63 8" transform="translate(0 -.9)" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".95"/><path d="M41 4.8 L47 1.2" transform="translate(0 -.3)" fill="none" stroke="#fff" stroke-width=".9" stroke-linecap="round"/></g><symbol id="gb-lqArt" viewBox="0 0 100 100" overflow="visible"><g transform="translate(0 -1)"><path d="M50 3 C59 8 76 14 91 14 V50 C91 77 73 92 50 99 C27 92 9 77 9 50 V14 C24 14 41 8 50 3 Z" fill="none" stroke="#1f6fd1" stroke-width="3.3" stroke-linejoin="round"/><path d="M50 3 C59 8 76 14 91 14 V50 C91 77 73 92 50 99 C27 92 9 77 9 50 V14 C24 14 41 8 50 3 Z" fill="none" stroke="#7fc4ff" stroke-opacity=".7" stroke-width="2.6" stroke-linejoin="round"/><path d="M50 3 C59 8 76 14 91 14 V50 C91 77 73 92 50 99 C27 92 9 77 9 50 V14 C24 14 41 8 50 3 Z" fill="none" stroke="#eaf6ff" stroke-width="1.7" stroke-linejoin="round"/><path d="M50 3 C59 8 76 14 91 14 V50 C91 77 73 92 50 99 C27 92 9 77 9 50 V14 C24 14 41 8 50 3 Z" transform="translate(50 52) scale(.992) translate(-50 -52)" fill="none" stroke="url(#gb-lqSpec)" stroke-width=".7" stroke-linejoin="round"/><path d="M50 3 C59 8 76 14 91 14 V50 C91 77 73 92 50 99 C27 92 9 77 9 50 V14 C24 14 41 8 50 3 Z" fill="none" stroke="#0e4fa6" stroke-opacity=".55" stroke-width=".5" stroke-linejoin="round"/><path d="M50 12 C58 16 72 22 83 22 V50 C83 71 69 83 50 91 C31 83 17 71 17 50 V22 C28 22 42 16 50 12 Z" transform="translate(0 1.2)" fill="#0f4fa8" fill-opacity=".35" filter="url(#gb-lqB1)"/><path d="M50 12 C58 16 72 22 83 22 V50 C83 71 69 83 50 91 C31 83 17 71 17 50 V22 C28 22 42 16 50 12 Z" fill="url(#gb-lqFace)"/><path d="M50 12 C58 16 72 22 83 22 V50 C83 71 69 83 50 91 C31 83 17 71 17 50 V22 C28 22 42 16 50 12 Z" fill="url(#gb-lqLow)"/><g clip-path="url(#gb-lqClipB)"><path d="M50 12 C58 16 72 22 83 22 V50 C83 71 69 83 50 91 C31 83 17 71 17 50 V22 C28 22 42 16 50 12 Z" fill="none" stroke="url(#gb-lqEdge)" stroke-width="5.5" stroke-opacity=".8" stroke-linejoin="round" filter="url(#gb-lqB2)"/><path d="M50 12 C58 16 72 22 83 22 V50 C83 71 69 83 50 91 C31 83 17 71 17 50 V22 C28 22 42 16 50 12 Z" transform="translate(50 52) scale(.9) translate(-50 -52)" fill="none" stroke="#2a86ea" stroke-opacity=".3" stroke-width="1.6" stroke-linejoin="round" filter="url(#gb-lqB1)"/><path d="M50 12 C58 16 72 22 83 22 V50 C83 71 69 83 50 91 C31 83 17 71 17 50 V22 C28 22 42 16 50 12 Z" transform="translate(50 52) scale(.955) translate(-50 -52)" fill="none" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/><path d="M50 12 C58 16 72 22 83 22 V50 C83 71 69 83 50 91 C31 83 17 71 17 50 V22 C28 22 42 16 50 12 Z" transform="translate(50 52) scale(.955) translate(-50 -52)" fill="none" stroke="#bfe2ff" stroke-width=".7" stroke-linejoin="round" stroke-opacity=".9"/></g><path d="M50 12 C58 16 72 22 83 22 V50 C83 71 69 83 50 91 C31 83 17 71 17 50 V22 C28 22 42 16 50 12 Z" fill="none" stroke="url(#gb-lqCont)" stroke-width="1.7" stroke-linejoin="round"/><path d="M50 12 C58 16 72 22 83 22 V50 C83 71 69 83 50 91 C31 83 17 71 17 50 V22 C28 22 42 16 50 12 Z" transform="translate(50 52) scale(.972) translate(-50 -52)" fill="none" stroke="url(#gb-lqSpec)" stroke-width=".8" stroke-linejoin="round"/><ellipse cx="38" cy="30" rx="18" ry="6.5" transform="rotate(-24 38 30)" fill="url(#gb-lqHi)"/><path d="M24 30 C25 26 31 24 38 21" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" stroke-opacity=".95"/><path d="M30 70 C34 80 42 84 50 86" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="1.2" stroke-linecap="round"/><use href="#gb-lqChev" transform="translate(0 29)"/><use href="#gb-lqChev" transform="translate(0 39)"/><use href="#gb-lqChev" transform="translate(0 49)"/><use href="#gb-lqChev" transform="translate(0 59)"/><use href="#gb-lqChev" transform="translate(0 69)"/><g clip-path="url(#gb-lqClipB)" opacity=".05"><rect width="100" height="100" filter="url(#gb-lqGrain)"/></g></g></symbol>';

  function gradeNumber(grade){
    var n;
    if(typeof grade==='number'){n=grade;}
    else if(typeof grade==='string'){
      var m=/^\s*[Pp]?\s*([1-5])\s*$/.exec(grade);
      n=m?Number(m[1]):0;
    }else{n=0;}
    return(n===1||n===2||n===3||n===4||n===5)?n:0;
  }
  function gradeLabel(grade){var n=gradeNumber(grade);return n?_TIERS[n].name:'';}

  // The one hidden defs block. Safe to call any number of times, and safe
  // where there is no document (node tests, a worker).
  function _gbEnsureDefs(){
    try{
      if(typeof document==='undefined'||!document||!document.body||!document.createElement)return;
      if(document.getElementById('gb-defs'))return;
      var h=document.createElement('div');
      h.id='gb-defs';
      h.setAttribute('aria-hidden','true');
      h.style.cssText='position:absolute;width:0;height:0;overflow:hidden';
      h.innerHTML='<svg width="0" height="0" focusable="false" aria-hidden="true"><defs>'+_DEFS+'</defs></svg>';
      document.body.appendChild(h);
    }catch(_){}
  }

  function gradeBadgeHTML(grade,size){
    var n=gradeNumber(grade);
    if(!n)return'';
    _gbEnsureDefs();
    var s=Math.round(Number(size));
    if(!isFinite(s)||s<12)s=s>0?12:22;
    if(s>200)s=200;
    var t=_TIERS[n];
    var label=t.name+' (P'+n+')';
    var open='<span class="gb '+t.cls+'" style="--gb-s:'+s+'px" role="img" aria-label="Grade '+label+'" title="'+label+'">';
    if(n===5){
      return open+'<i class="gb-h1"></i><i class="gb-h2"></i><svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><use href="#gb-lqArt"/><g transform="translate(0 -1)"><g clip-path="url(#gb-lqClipR)"><rect class="gb-sw" x="-30" y="-10" width="26" height="120" fill="url(#gb-lqSw)"/></g></g></svg></span>';
    }
    return open+(n===4?'<i class="gb-ring"></i>':'')+'<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><use href="#gb-a'+n+'"/></svg></span>';
  }

  // One plain line per grade, English and Urdu, for the My Profile hero.
  // No em dashes. THE URDU HAS NOT BEEN REVIEWED by an Urdu speaker.
  var _MOTIVATION={
    1:{en:'Every strong team starts here. Keep showing up and keep learning.',ur:'ہر مضبوط ٹیم یہیں سے شروع ہوتی ہے۔ آتے رہیں اور سیکھتے رہیں۔'},
    2:{en:'You are building real skill. Keep going.',ur:'آپ حقیقی مہارت بنا رہے ہیں۔ آگے بڑھتے رہیں۔'},
    3:{en:'Strong work. Your colleagues learn from how you do it.',ur:'عمدہ کام۔ آپ کے ساتھی آپ سے سیکھتے ہیں۔'},
    4:{en:'You lead by example. Thank you for raising the standard.',ur:'آپ مثال بن کر رہنمائی کرتے ہیں۔ معیار بلند کرنے کا شکریہ۔'},
    5:{en:'The highest grade. Thank you for all you carry for this team.',ur:'سب سے اعلیٰ درجہ۔ اس ٹیم کے لیے آپ کی ہر محنت کا شکریہ۔'}
  };
  function gradeMotivation(grade){var n=gradeNumber(grade);return n?{en:_MOTIVATION[n].en,ur:_MOTIVATION[n].ur}:null;}

  window.gradeMotivation=gradeMotivation;
  window.gradeNumber=gradeNumber;
  window.gradeLabel=gradeLabel;
  window.gradeBadgeHTML=gradeBadgeHTML;
})();

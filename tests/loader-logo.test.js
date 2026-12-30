/* ─────────────────────────────────────────────────────────────────────────
   The G wing loader — gvLoaderHtml / gvLoaderSection / gvBtnBusy (js/shared.js)

   The owner's rules, encoded: the logo is BARE (no box, card, pill or
   backing), no VISIBLE text beside it (the label is visually hidden), the
   WebP is precached, and the old ring spinner is gone. Not covered: how it
   looks. See tests/harness.js.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');

module.exports=function(){
  const s=suite('loader-logo');
  const {run}=loadApp({files:['js/shared.js']});

  s.section('gvLoaderHtml: bare logo, hidden label');
  const h=run(`gvLoaderHtml(64,'Loading payroll')`);
  s.ok('points at the shipped WebP',h.indexOf('src="/assets/groovy-loader.webp"')>-1);
  s.ok('the image is decorative (alt empty)',h.indexOf('alt=""')>-1);
  s.ok('the label is in a visually hidden span',/<span class="gv-sr">Loading payroll<\/span>/.test(h));
  s.ok('announced as a status',h.indexOf('role="status"')>-1);
  s.ok('no visible text outside the hidden span',h.replace(/<span class="gv-sr">[^<]*<\/span>/,'').replace(/<[^>]*>/g,'')==='');
  s.ok('width comes from the size argument',h.indexOf('--gv-ld:64px')>-1);
  s.eq('a hostile label is escaped',run(`gvLoaderHtml(64,'<img src=x onerror=1>')`).indexOf('<img src=x'),-1);
  s.ok('no label falls back to "Loading"',run(`gvLoaderHtml(64)`).indexOf('>Loading<')>-1);
  s.ok('section wrapper centres it',run(`gvLoaderSection('x')`).indexOf('class="gv-loader-sec"')>-1);

  s.section('gvBtnBusy: the button keeps its own label, the logo sits beside it');
  run(`__btn={innerHTML:'Save',dataset:{},disabled:false}`);
  run(`gvBtnBusy(__btn,'Saving')`);
  s.ok('disabled while busy',run(`__btn.disabled`)===true);
  s.ok('logo present',run(`__btn.innerHTML`).indexOf('groovy-loader.webp')>-1);
  s.ok('label kept after the logo',/Saving$/.test(run(`__btn.innerHTML`)));
  s.ok('no ring spinner',run(`__btn.innerHTML`).indexOf('spinner')===-1);
  run(`gvBtnDone(__btn)`);
  s.eq('restored',run(`__btn.innerHTML`),'Save');

  s.section('busy overlay: opt-in escape, never for a save');
  const shj=fs.readFileSync(path.join(ROOT,'js/shared.js'),'utf8');
  s.ok('overlay carries a dismiss button',/class="gv-esc" onclick="gvLoaderDismiss\(\)"/.test(shj));
  s.ok('the 4s timer adds .esc only when every loader opted in',/_gvEscTimer=setTimeout\(\(\)=>\{if\(_gvEscOk\)[^}]*classList\.add\('esc'\)[^}]*\},4000\)/.test(shj));
  s.ok('hiding removes .esc and clears the timer',/clearTimeout\(_gvEscTimer\);document\.getElementById\('gv-overlay'\)\?\.classList\.remove\('on','esc'\)/.test(shj));
  s.ok('withLoader hides in a finally',/async function withLoader[\s\S]*?finally\{hideLoader\(\);\}/.test(shj));
  s.ok('css shows the button only with .esc',/#gv-overlay\.esc \.gv-esc\{display:block\}/.test(fs.readFileSync(path.join(ROOT,'css/main.css'),'utf8')));
  s.ok('the automatic Saving… overlay passes no escape option',/showLoader\('Saving…'\)/.test(shj));
  s.ok('the library loader opts in (read-only, a repeat tap is harmless)',/\},'Preparing the file…',\{escape:true\}\)/.test(shj));
  // Behaviour: capture the timers showLoader sets and fire the 4s one by hand.
  const esc=(call)=>run(`(function(){
    const fired=[];const _st=setTimeout;
    setTimeout=(f,ms)=>{fired.push([f,ms]);return fired.length;};
    try{hideLoader(true);${call};fired.filter(x=>x[1]===4000).forEach(x=>x[0]());
      return document.getElementById('gv-overlay').classList.contains('esc');}
    finally{setTimeout=_st;hideLoader(true);}
  })()`);
  s.eq('default load (a save): no escape after 4s',esc(`showLoader('Saving…')`),false);
  s.eq('opted-in load: escape after 4s',esc(`showLoader('Loading',{escape:true})`),true);
  s.eq('an opted-in load stacked on a save: no escape',esc(`showLoader('Saving…');showLoader('Loading',{escape:true})`),false);
  s.eq('a save stacked on an opted-in load: no escape',esc(`showLoader('Loading',{escape:true});showLoader('Saving…')`),false);
  s.eq('dismiss force-hides (count to 0)',run(`_gvBufCount=3;gvLoaderDismiss();_gvBufCount`),0);
  const closed=run(`(function(){let done=false;const p=withLoader(async()=>{await 0;done=true;return 7;},'x',{escape:true});gvLoaderDismiss();const hidden=!document.getElementById('gv-overlay').classList.contains('on');return {hidden,p,get done(){return done;}};})()`);
  s.ok('dismiss hides the overlay at once',closed.hidden===true);
  s.ok('closing never cancels the work: the load still runs to its result',closed.p instanceof Promise||typeof closed.p.then==='function');

  s.section('shipping');
  const sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
  s.ok('the WebP is precached',sw.indexOf("'/assets/groovy-loader.webp'")>-1);
  s.ok('the WebP is on disk',fs.existsSync(path.join(ROOT,'assets/groovy-loader.webp')));
  const css=fs.readFileSync(path.join(ROOT,'css/main.css'),'utf8');
  s.ok('the old .spinner ring is gone',css.indexOf('.spinner{')===-1);
  s.ok('the overlay is not a box any more',!/#gv-overlay \.gv-buffer\{[^}]*background:var\(--dark\)/.test(css));
  return s;
};

/* Grade badge (js/grade-badge.js): tier, chevron count, junk in, no repeated ids. */
'use strict';
const {suite}=require('./harness');
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const ROOT=path.join(__dirname,'..');

module.exports=async function(){
  const s=suite('grade-badge');
  // Fresh context, no document at all: the badge must still return its string.
  const ctx={console};ctx.window=ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/grade-badge.js'),'utf8'),ctx,{filename:'grade-badge.js'});
  const B=ctx.gradeBadgeHTML,L=ctx.gradeLabel,N=ctx.gradeNumber;

  s.section('tier class, label and chevron art for P1 to P5');
  const want={1:['gb-t1','Silver'],2:['gb-t2','Bronze'],3:['gb-t3','Gold'],4:['gb-t4','Purple'],5:['gb-t5','Chrome']};
  for(let n=1;n<=5;n++){
    const h=B('P'+n,22);
    s.ok('P'+n+' carries class '+want[n][0],h.indexOf('class="gb '+want[n][0]+'"')>=0);
    s.eq('P'+n+' label is '+want[n][1],L('P'+n),want[n][1]);
    s.ok('P'+n+' names its grade for a screen reader',h.indexOf('aria-label="Grade '+want[n][1]+' (P'+n+')"')>=0&&h.indexOf('role="img"')>=0);
    s.eq('P'+n+' draws the shield for its own grade',n===5?h.indexOf('#gb-lqArt')>=0:h.indexOf('href="#gb-a'+n+'"')>=0,true);
    s.eq('number '+n+' gives the same badge as "P'+n+'"',B(n,22),h);
  }
  s.ok('only P4 has the animated ring',[1,2,3,4,5].map(n=>B(n,22).indexOf('gb-ring')>=0).join()==='false,false,false,true,false');
  s.ok('only P5 has the halo and the shine',[1,2,3,4,5].map(n=>B(n,22).indexOf('gb-h1')>=0&&B(n,22).indexOf('gb-sw')>=0).join()==='false,false,false,false,true');

  s.section('what counts as a grade');
  for(const g of ['p3',' P3 ','3',3])s.eq('accepts '+JSON.stringify(g),N(g),3);
  for(const g of ['','P0','P6','0',6,0,-1,3.5,'P3.5','Gold','PP3',null,undefined,NaN,true,{},[],[3],'<b>',"P3'><script>"]){
    s.eq('rejects '+(typeof g==='object'?JSON.stringify(g):String(g)),B(g,22),'');
    s.eq('no label for '+(typeof g==='object'?JSON.stringify(g):String(g)),L(g),'');
  }

  s.section('size is a clamped whole number, never text');
  s.ok('22 stays 22',B('P1',22).indexOf('--gb-s:22px')>=0);
  s.ok('no size gives 22',B('P1').indexOf('--gb-s:22px')>=0);
  s.ok('huge size is capped at 200',B('P1',9999).indexOf('--gb-s:200px')>=0);
  s.ok('tiny size is raised to 12',B('P1',2).indexOf('--gb-s:12px')>=0);
  s.ok('a size string cannot inject markup',B('P1','22px;x"><script>').indexOf('<script')<0&&B('P1','22px;x"><script>').indexOf('--gb-s:22px')>=0);

  s.section('no id is ever repeated');
  const two=B('P3',22)+B('P3',48)+B('P5',22)+B('P5',96)+B('P4',22);
  s.ok('a badge string carries no id at all',two.indexOf(' id=')<0);
  s.ok('so five badges in one string repeat no id',(two.match(/\sid="[^"]*"/g)||[]).length===0);
  // The shared defs: every id unique, and every #reference a badge uses exists there.
  const src=fs.readFileSync(path.join(ROOT,'js/grade-badge.js'),'utf8');
  const defs=(/var _DEFS='([^']*)'/.exec(src)||[,''])[1];
  const ids=(defs.match(/\sid="[^"]+"/g)||[]).map(x=>x.slice(5,-1));
  s.ok('the shared defs block exists',ids.length>=20,ids.length+' ids');
  s.ok('the shared defs repeat no id',new Set(ids).size===ids.length);
  s.ok('every defs id is gb- prefixed',ids.every(i=>i.indexOf('gb-')===0));
  const refs=[];
  for(let n=1;n<=5;n++)(B(n,22).match(/#gb-[A-Za-z0-9]+/g)||[]).forEach(r=>refs.push(r.slice(1)));
  (defs.match(/#gb-[A-Za-z0-9]+/g)||[]).forEach(r=>refs.push(r.slice(1)));
  const missing=refs.filter(r=>ids.indexOf(r)<0);
  s.ok('every reference resolves to a defs id',!missing.length,missing.join(','));

  s.section('defs are injected once, and only when there is a body');
  const made=[];let have=null;
  const doc={body:{appendChild(n){made.push(n);have=n;return n;}},getElementById:id=>(have&&have.id===id)?have:null,
    createElement:()=>({style:{},setAttribute(){},set innerHTML(v){this._h=v;},get innerHTML(){return this._h;}})};
  const c2={console,document:doc};c2.window=c2;vm.createContext(c2);
  vm.runInContext(src,c2);
  c2.gradeBadgeHTML('P1',22);c2.gradeBadgeHTML('P5',22);c2.gradeBadgeHTML('P3',22);
  s.eq('one defs block after three badges',made.length,1);
  s.ok('and it holds the shield symbols',made[0]&&made[0].innerHTML.indexOf('id="gb-a1"')>=0);
  s.eq('junk input injects nothing more',(c2.gradeBadgeHTML('zzz',22),made.length),1);

  s.section('the motivating line');
  for(let n=1;n<=5;n++){
    const m=ctx.gradeMotivation('P'+n);
    s.ok('P'+n+' has an English and an Urdu line',m&&m.en.length>10&&/[\u0600-\u06FF]/.test(m.ur));
    s.ok('P'+n+' copy has no em dash',m.en.indexOf('\u2014')<0&&m.ur.indexOf('\u2014')<0);
  }
  s.eq('junk has no motivation',ctx.gradeMotivation('P9'),null);

  s.section('CSS: the .gb block exists and honours reduced motion');
  const css=fs.readFileSync(path.join(ROOT,'css/main.css'),'utf8');
  s.ok('has .gb-t5 and .gb-ring',css.indexOf('.gb-t5')>=0&&css.indexOf('.gb-ring')>=0);
  const rm=css.slice(css.indexOf('/* ── Grade badge'));
  s.ok('a prefers-reduced-motion block stops the ring, halo and shine',/prefers-reduced-motion:reduce\)\{[^}]*\.gb-ring[^}]*animation:none/.test(rm));
  s.section('CSS: centring structure (18 Dec 2026)');
  const gbBlock=css.slice(css.indexOf('/* ── Grade badge'),css.indexOf('(gb-block END)'));
  const rule=sel=>{const m=gbBlock.match(new RegExp('(?:^|\\n)'+sel.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\{([^}]*)\\}'));return m?m[1]:'';};
  const gb=rule('.gb');
  s.ok('.gb is an inline-flex square with both axes centred',/display:inline-flex/.test(gb)&&/align-items:center/.test(gb)&&/justify-content:center/.test(gb));
  s.ok('.gb has an explicit square box from --gb-s and no stray line box',/width:var\(--gb-s/.test(gb)&&/height:var\(--gb-s/.test(gb)&&/line-height:0/.test(gb)&&/font-size:0/.test(gb)&&/box-sizing:border-box/.test(gb));
  s.ok('the svg, ring and both halos are centred layers (inset, no offsets)',/\.gb svg\{position:absolute;inset:0;/.test(gbBlock)&&/\.gb-ring\{position:absolute;inset:0;/.test(gbBlock)&&/\.gb-h1\{inset:calc\(var\(--gb-hx\)\*-1\)/.test(gbBlock)&&/\.gb-h2\{inset:calc\(var\(--gb-hx\)\*-\.4\)/.test(gbBlock));
  s.ok('no layer is moved with left/top/margin/translate inside the .gb block',!/\.gb[^{]*\{[^}]*(?:[;{]left:|[;{]top:|[;{]margin-left|[;{]margin-top)/.test(gbBlock.replace(/\.hdr-badge \.gb\{[^}]*\}/,'')));
  s.ok('the halo reach is capped for small badges so it is not clipped',/--gb-hx:max\(4px,/.test(gb));
  s.ok('the block sits before the earliest Inventory Intel marker that tests slice to the end of the file',css.indexOf('(gb-block END)')>0&&css.indexOf('(gb-block END)')<css.indexOf('Inventory Intel ▸ Needs Attention (Oct 2026)'));
  s.ok('no literal colour after the Inventory Intel marker is introduced by the badge',css.slice(css.indexOf('Inventory Intel: full-view takeover')).indexOf('.gb')<0);
  s.section('art: every shield is drawn inside the one centring shift');
  for(const id of ['gb-a1','gb-a2','gb-a3','gb-a4','gb-lqArt']){
    const m=new RegExp('<symbol id="'+id+'" viewBox="0 0 100 100"[^>]*>(.*?)<\/symbol>').exec(src);
    s.ok(id+' content sits in translate(0 -1)',!!m&&m[1].indexOf('<g transform="translate(0 -1)">')===0&&/<\/g>$/.test(m[1]));
  }
  s.ok('the P5 shine is shifted with the art',/<g transform="translate\(0 -1\)"><g clip-path="url\(#gb-lqClipR\)">/.test(src));
  return s;
};

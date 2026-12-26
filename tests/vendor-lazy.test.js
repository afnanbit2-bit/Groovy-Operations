/* SheetJS and jsPDF are not loaded with the page: gvLib (js/shared.js) loads each the first time it is needed.
   Held: no tag for them in index.html; one tag for calls at the same time; an answer at once when already there; the CDN copy when ours
   fails; a failure is said and never remembered; no js file uses either library without gvLib; a print that failed is not recorded.
   The real files in a real browser: tests/smoke-browser.js. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {loadApp,suite,ROOT}=require('./harness.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

// The loader's own lines out of js/shared.js, with a document whose script tags the test answers.
function loader(){
  const src=read('js/shared.js'),a=src.indexOf('const _GV_LIBS='),b=src.indexOf('// Non-blocking top progress bar',a);
  const x={tags:[],toasts:[],errors:[],covered:0,timers:[]};
  const ctx={window:{},Promise,Error,setTimeout:(f,ms)=>x.timers.push({f,ms,at:x.now+ms}),clearTimeout:n=>{x.timers[n-1]=null;},console:{error:(...m)=>x.errors.push(m.join(' '))},
    showToast:m=>x.toasts.push(m),withLoader:async fn=>{x.covered++;try{return await fn();}finally{x.covered--;}},
    document:{createElement:()=>({remove(){this.gone=true;}}),head:{appendChild:s=>x.tags.push(s)}}};
  vm.createContext(ctx);vm.runInContext(src.slice(a,b),ctx);
  // Moves the clock on: fires each timer due by then, in order, and lets the waiting code go on after each.
  x.now=0;
  x.until=async t=>{for(;;){
    const n=x.timers.filter(m=>m&&m.at<=t).sort((p,q)=>p.at-q.at)[0];
    if(!n){x.now=t;return;}
    x.timers[x.timers.indexOf(n)]=null;x.now=n.at;n.f();await tick();
  }};
  return Object.assign(x,{win:ctx.window,gvLib:ctx.gvLib});
}
const tick=()=>new Promise(r=>setImmediate(r));

// Each function that uses a library and does not ask gvLib for it first. The two named here are handed a workbook SheetJS has already read.
const GIVEN=/^function (_fulfillParseWorkbook|mktImportFromWorkbook)\(/;
function unguarded(src){
  const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[\s;{}])\/\/.*$/gm,'$1');
  return code.split(/^(?= {0,2}(?:window\.\w+ *= *(?:async )?function|(?:async )?function ))/m).map(s=>s.trim()).filter(fn=>!GIVEN.test(fn)&&
    [[/\bXLSX\.\w/,"gvLib('xlsx')"],[/\bnew jsPDF\b|=\s*window\.jspdf\b/,"gvLib('jspdf')"]].some(([use,ask])=>{
      const u=fn.search(use),g=fn.indexOf(ask);return u>-1&&(g<0||g>u);
    })).map(fn=>fn.slice(0,60));
}

module.exports=async function(){
  const s=suite('vendor-lazy');

  s.section('index.html and the offline copy');
  const tags=read('index.html').match(/<script[^>]*src="[^"]*"/g);
  s.ok('no script tag for SheetJS or jsPDF',!tags.some(t=>/xlsx|jspdf/i.test(t)));
  s.ok('JsBarcode, qrcode and flatpickr keep theirs',['jsbarcode','qrcode-generator','flatpickr'].every(n=>tags.some(t=>t.indexOf('/assets/vendor/'+n)>0)));
  const local=read('js/shared.js').match(/\/assets\/vendor\/[^']+(?=')/g);
  s.ok('both files gvLib asks for exist and are kept offline by sw.js',local.length===2&&local.every(u=>fs.existsSync(path.join(ROOT,u))&&read('sw.js').indexOf("'"+u+"'")>0),local.join(', '));

  s.section('gvLib');
  {
    const L=loader(),a=L.gvLib('xlsx'),b=L.gvLib('xlsx');
    s.eq('two calls at the same time share one tag',L.tags.length,1);
    s.ok('it is our own copy',/^\/assets\/vendor\/xlsx-/.test(L.tags[0].src));
    s.eq('the page is covered meanwhile (no second tap)',L.covered,1);
    s.eq('nothing is said before 400 ms',L.toasts.length+'/'+L.timers[0].ms,'0/400');
    L.timers[0].f();s.eq('then it says so',L.toasts.join(),'Preparing the file…');
    const lib=L.win.XLSX={};L.tags[0].onload();
    s.ok('both get the library',await a===lib&&await b===lib);
    s.ok('the cover and the timer are gone',L.covered===0&&L.timers[0]===null);
    s.ok('once it is there: an answer with no new tag and no cover',await L.gvLib('xlsx')===lib&&L.tags.length===1);
    L.gvLib('jspdf');s.ok('jsPDF is its own file',/^\/assets\/vendor\/jspdf-/.test(L.tags[1].src));
  }
  {
    const L=loader(),p=L.gvLib('jspdf');
    L.tags[0].onerror();await tick();
    s.ok('ours fails: the CDN copy is tried, and logged',L.tags.length===2&&/^https:\/\/cdnjs/.test(L.tags[1].src)&&L.errors.length===1);
    const lib=L.win.jspdf={};L.tags[1].onload();s.ok('and is used',await p===lib);
  }
  {
    const L=loader(),p=L.gvLib('xlsx').then(()=>'ok',e=>e.message);
    L.tags[0].onload();await tick();   // a file that arrives without the library in it is a failure too
    L.tags[1].onerror();
    s.ok('both fail: it rejects in plain words',/did not load/.test(await p)&&L.covered===0);
    const q=L.gvLib('xlsx');s.eq('the next call tries again',L.tags.length,3);
    const lib=L.win.XLSX={};L.tags[2].onload();s.ok('and can succeed',await q===lib);
  }
  {
    const L=loader();let end='';
    L.gvLib('xlsx').catch(e=>{end=L.now+' '+e.message;});
    await L.until(10999);s.eq('a stalled line: 11 s for our own copy',L.tags.length,1);
    await L.until(11000);s.ok('then its tag goes and the CDN copy is tried',L.tags[0].gone&&L.tags.length===2);
    await L.until(22000);
    s.ok('both stalled: it rejects at 22 s, before the cover clears itself at 25 s',/^22000 .*did not load/.test(end)&&L.tags[1].gone&&L.covered===0,end);
    const q=L.gvLib('xlsx');s.eq('the next call tries again',L.tags.length,3);
    const lib=L.win.XLSX={};L.tags[0].onload();L.tags[1].onload();await tick();
    s.ok('files that arrive late break nothing: no new tag, still one cover',L.tags.length===3&&L.covered===1);
    await L.until(33000);s.ok('and the library they brought is given back',await q===lib&&L.covered===0);
    s.ok('the tap after that has it at once',await L.gvLib('xlsx')===lib&&L.tags.length===3);
  }

  s.section('every use goes through gvLib');
  const files=fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js')&&f!=='shared.js');
  s.eq('no js file uses SheetJS or jsPDF without it',files.flatMap(f=>unguarded(read('js/'+f)).map(x=>f+': '+x)).join('\n'),'');
  const users=files.filter(f=>/gvLib\('/.test(read('js/'+f)));
  s.ok('the check sees each user: without its gvLib it is named',users.length>=18&&users.every(f=>unguarded(read('js/'+f).replace(/gvLib\('/g,"noLib('")).length>0),users.length+' files');

  s.section('a print that failed is not recorded as a print');
  for(const [made,want] of [[undefined,1],[false,0]]){
    const a=loadApp({files:['js/po-print.js'],globals:{allPOs:[]}});
    a.ctx.window.printDocument=async()=>made;
    await a.ctx.window.poPrintRun({id:'PO-1',fbKey:'k',sizes:{M:5}},{});
    s.eq(made===false?'no PDF made: no print log':'PDF made: one print log',a.state.txCount+a.state.plainWriteCount,want);
  }
  return s;
};

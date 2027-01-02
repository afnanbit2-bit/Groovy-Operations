#!/usr/bin/env node
/* QC supplier claims: the real screens in a real browser. `node tests/e2e-qc-claims.js [out-folder]` (not part of tests/run.js: it needs Chromium and writes screenshots).
   Loads every classic script of index.html in the real order (as tests/smoke-browser.js does), with the QC switch ON (the served copy of js/qc-v1-write.js only), a fake store in place of Firebase
   and a fake data layer (qclaimd*) built on the REAL rules of js/qc-claims-core.js, so the real screens, styles and saves of js/qc-claims-views.js run. Nothing is read or written anywhere else.
   Checks: no console error, no sideways scroll, nothing cut off at the right edge or clipped, no money on the QC manager's screens. Screenshots: 360 px (touch) and 1280 px, light and dark.
   Not proved: the real Firestore rules and transactions (tests/qc-claims-data.test.js and the rules emulator), a phone, a printer. Made-up data: Vendor A, rate 10. */
'use strict';
const fs=require('fs'),path=require('path'),http=require('http');
const ROOT=path.join(__dirname,'..'),OUT=process.argv[2]||'/mnt/project-files/qc-claims/shots';
fs.mkdirSync(OUT,{recursive:true});
fs.readdirSync(OUT).filter(f=>/\.png$/.test(f)).forEach(f=>fs.unlinkSync(path.join(OUT,f)));   // the folder matches this run, no stale picture
const TYPES={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.ttf':'font/ttf','.svg':'image/svg+xml','.woff2':'font/woff2'};
const idx=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
const srcs=[...idx.matchAll(/<script src="(\/(?:assets\/vendor|js)\/[^"]+)"/g)].map(m=>m[1]);
const css=[...idx.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1]);

const PAGE=`<!doctype html><html data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${css.map(h=>`<link rel="stylesheet" href="${h}">`).join('\n')}
<style>html,body{height:auto!important;overflow:visible!important}body{margin:0;background:var(--bg,#f4f4f4)}#vna{min-height:100vh;background:var(--background)}#main-content{padding:12px;max-width:1100px;margin:0 auto}html[data-theme=dark] body{background:#141414}</style></head>
<body><div id="main-content"></div><div id="vwrap" hidden><div id="vna" class="grvy-studio vna"><div id="vna-page" class="vna-page"></div></div></div>
<script>window.__errs=[];window.addEventListener('error',function(e){window.__errs.push(String(e.message));});</script>
${srcs.map(s=>`<script src="${s}"></script>`).join('\n')}
<script>
/* the fake world: a session, a tiny store for the undo scan, and the claims */
window.db={};window.collection=function(d,n){return{col:n};};window.where=function(){return{};};window.query=function(c){return c;};
window.__undone=['CL-3-2'];window.__toasts=[];window.showToast=function(m){window.__toasts.push(String(m));};
window.getDocs=async function(q){if(q&&q.col==='vendor_book')return{metadata:{},docs:window.__book.map(function(b){return{id:b.no,data:function(){return b;}};})};return{metadata:{},docs:window.__undone.map(function(u){return{data:function(){return{type:'rework_undo',undoes:u};}};})};};window.__book=[{kind:'vendor',no:'V-a',name:'Vendor A',names:[],date:'2026-01-01',amount:0,note:'',status:'posted',by:'afnan',ts:1,rev:1,edits:[],stores:[]},{kind:'vendor',no:'V-b',name:'Vendor B',names:[],date:'2026-01-01',amount:0,note:'',status:'posted',by:'afnan',ts:1,rev:1,edits:[],stores:[]}];
window.qclWant=function(){};window.qclStart=function(){};window.qcv1ClockReady=function(){return null;};window.qclStopEntries=function(){};
window.doc=function(d,c,id){return{col:c,id:id};};window.getDoc=async function(r){var p=r.col==='pos'&&window.__poDocs[r.id];return{exists:function(){return!!p;},data:function(){return p;},metadata:{}};};
window.__poDocs={'PO-1405':{id:'PO-1405',flow:2,work:{printing:true},jobs:[{kind:'printing',vendor:'Vendor A'}]},'PO-1406':{id:'PO-1406',flow:2,work:{},jobs:[]}};
window.__pos=[{id:'PO-1404',code:'GP061',name:'Crew tee black'},{id:'PO-1406',code:'GP059',name:'Crew tee white'}];
var _mk=function(id,o){return Object.assign({id:id,poId:'PO-1404',vendorId:'V-a',vendorName:'Vendor A',job:'printing',items:[{size:'M',pieces:4,fault:'smudge',srcEntryId:id+'-1'},{size:'L',pieces:6,fault:'holes',srcEntryId:id+'-2'}],pieces:10,status:'waiting',proofRef:'ph/'+id,
  openedBy:'shahmeer',openedAt:1767000000000,decidedBy:'',decidedAt:0,rejectReason:'',adjustNo:'',billId:'',reversals:0,rev:2},o||{});};
var _price=function(c,rate,o){return Object.assign(c,{rate:rate,amount:c.pieces*rate,pricedBy:'afnan',pricedAt:5,adjAmount:null,adjReason:'',deducted:0},o||{});};
window.__reset=function(){
  window.__claims=[_mk('CL-1',{status:'draft',vendorId:null,vendorName:'Vendor A'}),_mk('CL-2',{poId:'PO-1406',job:'stitching',vendorId:null,vendorName:'Vendor C',status:'unlinked',pieces:3,items:[{size:'S',pieces:3,fault:'stain',srcEntryId:'CL-2-1'}]}),
    _price(_mk('CL-3'),10),_mk('CL-4',{status:'rejected',rejectReason:'The print is inside the agreed shade',decidedBy:'afnan'}),
    _price(_mk('CL-5',{status:'deducted',decidedBy:'afnan',adjustNo:'VA-CL-0000005-A0',billId:'PO-1404-printing'}),10,{deducted:100}),
    _price(_mk('CL-6',{status:'next_bill',decidedBy:'afnan'}),10,{adjAmount:80,adjReason:'Two pieces can still be sold'}),_mk('CL-7',{status:'waiting',poId:'PO-1406',pieces:2,items:[{size:'M',pieces:2,fault:'holes',srcEntryId:'CL-7-1'}]}),_mk('CL-8',{poId:'PO-1405',vendorId:null,vendorName:'Vendor A',status:'unlinked',pieces:2,items:[{size:'M',pieces:2,fault:'holes',srcEntryId:'CL-8-1'}]})];
  window.__claims.forEach(function(c){if(c.status==='draft')return;});
};
window.__reset();
var _own=function(){return qclaimdIsOwner(session.u);};
var _strip=function(c){var o={};Object.keys(c).forEach(function(k){if(QCLAIMD_MONEY.indexOf(k)<0)o[k]=c[k];});return o;};
var _find=function(id){return window.__claims.filter(function(c){return c.id===id;})[0];};
var _put=function(id,r){if(r.ok&&!r.noop){Object.assign(_find(id),r.claim);}return r;};
var _asOwner=function(id){if(!_own())throw new Error('Only an owner can do this.');return _find(id);};
window.qclaimdLoad=async function(){if(window.__mode==='error')throw Object.assign(new Error('offline'),{code:'unavailable'});if(window.__mode==='empty')return[];return window.__claims.map(function(c){return _own()?Object.assign({},c):_strip(c);});};
window.qclaimdCreate=async function(rows,o){var n=window.__claims.length+1,r=qclaimBuild(rows,{id:'CL-'+n,by:session.u,at:Date.now(),proofRef:o&&o.proofRef});if(r.ok)window.__claims.push(r.claim);return r;};
window.qclaimdSubmit=async function(id){var r=qclaimSubmit(_strip(_find(id)),{hasBill:false});return _put(id,r);};
window.qclaimdPrice=async function(id,rate){return _put(id,qclaimPrice(_asOwner(id),{rate:rate,user:session.u,isOwner:qclaimdIsOwner,at:Date.now()}));};
window.qclaimdAdjust=async function(id,amt,why){return _put(id,qclaimAdjust(_asOwner(id),amt,why));};
window.qclaimdReject=async function(id,why){return _put(id,qclaimReject(_asOwner(id),{user:session.u,isOwner:qclaimdIsOwner,at:Date.now()},why));};
window.qclaimdRelink=async function(id){return{ok:true,claim:_find(id),noop:true};};
window.qclaimdLink=async function(id,v){var c=_asOwner(id);c.vendorId=v;c.vendorName=v==='V-a'?'Vendor A':'Vendor B';c.status='waiting';return{ok:true,claim:c};};
window.qclaimdApprove=async function(id){var c=_asOwner(id),r=qclaimApprove(c,{user:session.u,isOwner:qclaimdIsOwner,at:Date.now(),date:'2027-01-03',bill:{id:'PO-1404-printing',total:5000},billPaid:false});if(r.ok&&!r.noop)Object.assign(c,r.claim);return r;};
window.qclaimdReverse=async function(id,ids){var c=_asOwner(id),r=qclaimReverse(c,ids,{by:session.u,at:Date.now(),date:'2027-01-03'});if(r.ok&&!r.noop)Object.assign(c,r.claim);return r;};
window.qcsmaBundles=function(){return{state:'ok',rows:[]};};window.qcsmaArrivals=function(){return{state:'ok',rows:[],full:false};};window.qcsmaPins=function(){return{state:'ok',rows:[]};};
window.qcsData=function(){var rows=window.__pos.map(function(p){return{id:p.id,code:p.code,name:p.name,cut:100,recv:100,left:0,group:'receiving',closed:false,readable:true};});return{state:'ok',error:'',rows:rows,get:function(id){return rows.filter(function(r){return r.id===id;})[0]||null;}};};
window.qcsPo=function(id){return{state:'ok',po:{id:id,flow:2,code:'GP061',name:'Crew tee black',jobs:[{kind:'printing',vendor:'Vendor A'}]}};};
window.qcsEntries=function(id){var log=[{id:id+'-W-1',type:'rework',status:'live',outcome:'failed',size:'M',total:3,fault:'stitching',poId:id},{id:id+'-W-2',type:'rework',status:'live',outcome:'failed',size:'L',total:2,fault:'fabric',poId:id},
  {id:id+'-W-3',type:'rework',status:'live',outcome:'failed',size:'S',total:1,fault:'other',note:'other: a long written fault that goes on to test the wrapping of it',poId:id},{id:id+'-W-4',type:'rework',status:'live',outcome:'fixed',size:'M',total:5,poId:id}];
  return{state:'ok',error:'',rows:log};};
window.__setup=function(user,mode){session={u:user,name:user==='afnan'?'Owner':user==='claude'?'Test login':'QC manager',role:'worker',uid:'u-'+user};window.__mode=mode||'';window.__reset();window.__pos=window.__pos;
  qclaimvForget();_qcs.login='';_qcs.drafts={};_qcs.stack=[];_qcs.id='';var m=document.getElementById('main-content');m.innerHTML='';currentPage='qc-dept';window.showPage=function(){};};
window.__open=function(id,arg){_qcs.next={id:id,arg:arg||''};qcdRenderPage(document.getElementById('main-content'));};
window.__vendor=function(user,mode){session={u:user,name:user,role:'worker',uid:'u-'+user};window.__mode=mode||'';window.__reset();qclaimvForget();document.getElementById('main-content').hidden=true;document.getElementById('vwrap').hidden=false;
  var f=function(){document.getElementById('vna-page').innerHTML='<div class="vna-head"><div><h1>Vendor A</h1><p class="vna-mute">Printing. POs from 1 Jan 2026.</p></div></div>'+qclaimvVendorHTML('V-a',{esc:_vnaEsc,btn:_vnaB,paint:f});};f();};
window.__back=function(){document.getElementById('main-content').hidden=false;document.getElementById('vwrap').hidden=true;};
</script></body></html>`;

function findBrowser(){
  try{const p=require('playwright').chromium.executablePath();if(fs.existsSync(p))return p;}catch(e){}
  return null;
}
const server=http.createServer((req,res)=>{
  const url=decodeURIComponent(req.url.split('?')[0]);
  if(url==='/__claims'){res.writeHead(200,{'Content-Type':'text/html'});return res.end(PAGE);}
  const file=path.join(ROOT,url.replace(/^\/+/,''));
  if(!file.startsWith(ROOT)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);return res.end('not found');}
  let body=fs.readFileSync(file);
  if(url.startsWith('/js/qc-v1-write.js')){const t=body.toString('utf8');if(!t.includes('const QCV1_ALL=false;'))throw new Error('the switch moved');body=Buffer.from(t.replace('const QCV1_ALL=false;','const QCV1_ALL=true;'));}   // the served copy only
  res.writeHead(200,{'Content-Type':TYPES[path.extname(file)]||'application/octet-stream'});res.end(body);
});

(async()=>{
  const {chromium}=require('playwright');
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch();
  const results=[];let fails=0;
  const note=(ok,what)=>{results.push((ok?'PASS ':'FAIL ')+what);if(!ok)fails++;};
  const SIZES=[{name:'360',w:360,h:780,touch:true},{name:'1280',w:1280,h:900,touch:false}];
  for(const sz of SIZES)for(const theme of ['light','dark']){
    const ctx=await browser.newContext({viewport:{width:sz.w,height:sz.h},hasTouch:sz.touch,isMobile:sz.touch,deviceScaleFactor:1});
    const page=await ctx.newPage(),errs=[];
    page.on('pageerror',e=>errs.push('pageerror: '+e.message+' '+String(e.stack).split('\n').slice(1,4).join(' ')));
    page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errs.push('console: '+m.text());});
    await page.goto(base+'/__claims');await page.waitForFunction(()=>typeof qclaimvList==='function'&&typeof qcsRenderPage==='function');
    await page.evaluate(t=>{document.documentElement.setAttribute('data-theme',t);},theme);
    const tag=sz.name+'-'+theme;
    const wait=ms=>page.waitForTimeout(ms);
    const shotFixed=async(name)=>{
      await wait(200);
      await page.screenshot({path:path.join(OUT,name+'-'+tag+'.png')});
      const r=await page.evaluate(()=>{const d=document.querySelector('.qcs-dlg');if(!d)return null;const b=d.getBoundingClientRect();return{t:b.top,l:b.left,r:b.right,b:b.bottom,vw:document.documentElement.clientWidth,vh:window.innerHeight};});
      note(!!r&&r.t>=-1&&r.l>=-1&&r.r<=r.vw+1&&r.b<=r.vh+1,name+' dialog is inside the viewport '+tag+(r?' '+JSON.stringify(r):''));
    };
    const shot=async(name,note_)=>{
      await wait(120);
      const f=path.join(OUT,name+'-'+tag+'.png');const H=await page.evaluate(()=>document.documentElement.scrollHeight),n=Math.min(8,Math.ceil(H/sz.h));   // tall pages are saved in slices of one screen: a tall single shot is not painted below the first screen in headless Chromium
      for(let i=0;i<n;i++){await page.evaluate(y=>window.scrollTo(0,y),i*sz.h);await wait(80);await page.screenshot({path:f.replace('.png',(n>1?'-p'+(i+1):'')+'.png')});}
      await page.evaluate(()=>window.scrollTo(0,0));
      const m=await page.evaluate(()=>{
        const vw=document.documentElement.clientWidth,out={side:document.documentElement.scrollWidth>vw+1,cut:[],clip:[]};
        document.querySelectorAll('#main-content *,#vwrap *').forEach(el=>{
          const r=el.getBoundingClientRect();if(!r.width||!r.height)return;
          const cs=getComputedStyle(el);if(cs.visibility==='hidden'||cs.display==='none')return;
          if(r.right>vw+1&&!el.closest('.vna-t,.qcs-tw,.qcs-tabs'))out.cut.push((el.className||el.tagName)+' '+Math.round(r.right));
          if(/hidden|clip/.test(cs.overflowX)&&el.scrollWidth>el.clientWidth+1&&el.clientWidth>0&&el.textContent.trim())out.clip.push((el.className||el.tagName)+' '+el.scrollWidth+'>'+el.clientWidth);
        });
        return out;
      });
      const ok=!m.side&&!m.cut.length&&!m.clip.length;
      note(ok,name+' '+tag+(ok?'':' overflow: '+JSON.stringify(m).slice(0,300)));
      return m;
    };
    const text=()=>page.evaluate(()=>document.getElementById('main-content').innerText);
    const go=async(user,mode,screen,arg)=>{await page.evaluate(([u,m])=>window.__setup(u,m),[user,mode]);await page.evaluate(([s,a])=>window.__open(s,a),[screen,arg||'']);await wait(200);};

    // QC manager: home (needs you), claims list, empty, error, new claim
    await go('shahmeer','','mg-home');await wait(200);
    let t=await text();note(/Supplier claims/.test(t)&&/Claims to send/.test(t),'needs-you has the claims tiles '+tag);await shot('qc-needs-you');
    await page.evaluate(()=>qcsGo('mg-claims'));await wait(250);t=await text();
    await shot('qc-claims-list');
    note(!/Rs\s?\d|rupee|\brate\b/i.test(t)&&!/Confirm vendor|The PO names/.test(t),'QC list shows no money and no vendor suggestion '+tag);
    note(/Pending, not linked/.test(t)&&/No vendor is linked yet|no open bill/.test(t)&&/Drafts to send/.test(t)&&/Rejected by the owner/.test(t)&&/Owed on next bill/.test(t)&&/Deducted on the bill/.test(t),'QC list has every group and the reason '+tag);
    await page.evaluate(()=>{window.__mode='empty';qclaimvForget();qcsRepaint(true);});await wait(250);await shot('qc-claims-empty');note(/No claims yet/.test(await text()),'empty state says so '+tag);
    await page.evaluate(()=>{window.__mode='error';qclaimvForget();qcsRepaint(true);});await wait(250);await shot('qc-claims-error');t=await text();note(/Claims not read/.test(t)&&/Try again/.test(t)&&!/No claims yet/.test(t),'error state, never a zero '+tag);
    await page.evaluate(()=>{window.__mode='';qclaimvForget();qcsGo('mg-claim-new');});await wait(250);await shot('qc-new-claim-start');
    if(process.env.DBG)console.log('DBG',JSON.stringify(await text()).slice(0,600),JSON.stringify(errs));
    await page.selectOption('#main-content select >> nth=0','PO-1404');await wait(250);
    note((await page.$$('#main-content .qcs-chk input')).length===3,'new claim lists the 3 failed rows (fixed one left out) '+tag);
    await page.selectOption('#main-content select >> nth=1','printing');await wait(300);
    await shot('qc-new-claim-pick');
    await page.click('button:has-text("Save and send to the owner")');await wait(300);t=await text();
    note(/Pick at least one failed piece/.test(t),'saving with nothing picked says so '+tag);
    const cbs=await page.$$('#main-content .qcs-chk input');await cbs[0].check({force:true});await cbs[2].check({force:true});
    await page.fill('#main-content input[aria-label="Proof"]','ph/77');await wait(100);
    await shot('qc-new-claim-filled');
    await page.click('button:has-text("Save and send to the owner")');await wait(600);t=await text();
    note(/Supplier claims/.test(t)&&await page.evaluate(()=>window.__claims.length)===9,'new claim saved and the list is back '+tag);
    note(await page.evaluate(()=>{var c=window.__claims[8];return c&&c.status==='unlinked'&&c.pieces===4&&!('rate' in c);}),'the saved claim is unlinked, 4 pieces, no rate '+tag);
    // test login
    await go('claude','','mg-claims');t=await text();note(/Look only/.test(t)&&!/Rs\s?\d/.test(t),'test login: look only, no money '+tag);await shot('test-login-claims');
    await page.evaluate(()=>qcsGo('ow-claims'));await wait(300);t=await text();note(/Money is for the owners/.test(t)&&!/Rs\s?\d/.test(t)&&!/Approve/.test(t),'test login on the owner screen: no money, no approve '+tag);
    note(!/Not read|…|Rework undone/.test(t),'test login: no tile that reads "Not read" or stays "…" '+tag);await shot('test-login-owner');

    // owner
    await go('afnan','','ow-claims');await wait(400);t=await text();
    await shot('owner-claims');
    note(/Rs 100/.test(t)&&/Rs 80/.test(t)&&/Approve/.test(t)&&/Reject/.test(t)&&/Reverse claim/.test(t)&&/Rework undone/.test(t),'owner sees money, Approve, Reject and the undone rework '+tag);
    if(process.env.DBG)console.log('DBG2',JSON.stringify((await text()).slice(0,900)),JSON.stringify(await page.evaluate(()=>({st:_qclaimv.state,ex:_qclaimv.ex.state,us:_qclaimv.ex.undoneState,vs:_qclaimv.ex.vendorState,un:_qclaimv.ex.undone}))),JSON.stringify(errs));
    const tiles=()=>page.evaluate(()=>[].map.call(document.querySelectorAll('#main-content .qclaimv-tiles .qcs-tile'),t=>({t:t.innerText.replace(/\s+/g,' ').trim(),y:Math.round(t.getBoundingClientRect().top),w:Math.round(t.getBoundingClientRect().width)})));
    let tl=await tiles();
    note(tl.length===3&&tl.some(x=>/^Rework undone 1$/.test(x.t))&&!tl.some(x=>/…|Not read/.test(x.t)),'owner: the Rework undone tile is a real count (1) '+tag+' '+JSON.stringify(tl.map(x=>x.t)));
    note(sz.w<600||new Set(tl.map(x=>x.y)).size===1,'owner tiles stand in one row at '+sz.name+' '+tag);
    const hs=await page.evaluate(()=>[...new Set([].map.call(document.querySelectorAll('#main-content .qcs-card .qcs-btn'),b=>Math.round(b.getBoundingClientRect().height)))]);
    note(hs.length===1,'every button of the claim cards has one height '+tag+' '+JSON.stringify(hs));
    note(!/were taken back|Ask for another|Change the rate|Why it is not/.test(t)&&/Billing adjustment/.test(t),'wording: no old phrase '+tag);
    await page.click('button:has-text("Reverse claim")');await wait(700);
    note(await page.evaluate(()=>window.__claims.find(c=>c.id==='CL-3').pieces)===4,'Reverse claim cut the claim back to 4 pieces '+tag);
    tl=await tiles();note(tl.length===2&&!tl.some(x=>/Rework undone|…|Not read/.test(x.t)),'after the reverse nothing is undone: two tiles, no stuck "…" '+tag+' '+JSON.stringify(tl.map(x=>x.t)));
    await shot('owner-claims-after-reverse');
    await page.fill('#main-content input[aria-label="Rate per piece"] >> nth=0','12');
    // the first open claim that is waiting and unpriced gets a rate, then approve
    const priced0=await page.evaluate(()=>window.__claims.find(c=>c.id==='CL-7').rate);note(priced0===undefined,'CL-7 starts unpriced '+tag);
    await page.evaluate(()=>{window.__open('ow-claims');});await wait(400);
    // price CL-7 through its card
    const card7=page.locator('.qcs-card',{hasText:'CL-7 ·'});
    await card7.locator('input[aria-label="Rate per piece"]').fill('15');await card7.locator('button:has-text("Save the rate")').click();await wait(500);
    note(await page.evaluate(()=>window.__claims.find(c=>c.id==='CL-7').rate)===15,'an owner prices a claim from the screen '+tag);
    await card7.locator('button:has-text("Approve")').click();await wait(600);
    note(await page.evaluate(()=>window.__claims.find(c=>c.id==='CL-7').status)==='deducted','an owner approves a priced claim: deducted '+tag);
    // the PO names exactly one vendor for CL-8: one tap confirms it; CL-2 (no match) keeps the picker only
    const card8=page.locator('.qcs-card',{hasText:'CL-8 ·'});
    note(/The PO names Vendor A/.test(await card8.innerText())&&await card8.locator('button:has-text("Confirm vendor")').count()===1,'CL-8 offers the vendor the PO names '+tag);
    note(await page.locator('.qcs-card',{hasText:'CL-2 ·'}).locator('button:has-text("Confirm vendor")').count()===0,'CL-2 (no single match) has no Confirm vendor, only the picker '+tag);
    await card8.locator('button:has-text("Confirm vendor")').click();await wait(500);
    note(await page.evaluate(()=>window.__claims.find(c=>c.id==='CL-8').vendorId)==='V-a','Confirm vendor links it in one tap '+tag);
    // an unlinked claim must be linked before approval
    const card2=page.locator('.qcs-card',{hasText:'CL-2 ·'});
    await shot('owner-claims-priced');
    if(process.env.DBG)console.log('DBG3',JSON.stringify(await card2.innerText()).slice(0,700),JSON.stringify(await page.evaluate(()=>({ex:_qclaimv.ex.state,v:_qclaimv.ex.vendors.length,vs:_qclaimv.ex.vendorState}))));
    await card2.locator('select').selectOption('V-b');await card2.locator('button:has-text("Link vendor")').click();await wait(500);
    note(await page.evaluate(()=>window.__claims.find(c=>c.id==='CL-2').vendorId)==='V-b','an owner links the vendor '+tag);
    // reject with a reason
    const card4=page.locator('.qcs-card',{hasText:'CL-3 ·'});
    await card4.locator('button:has-text("Reject")').first().click();await wait(300);
    await shotFixed('owner-reject-dialog');
    await page.fill('.qcs-dlg textarea','The fault is inside the agreed allowance');await page.click('.qcs-dlg button:has-text("Reject claim")');await wait(600);
    note(await page.evaluate(()=>window.__claims.find(c=>c.id==='CL-3').status)==='rejected','Reject with a reason works '+tag);
    await page.evaluate(()=>{window.__mode='empty';qclaimvForget();qcsRepaint(true);});await wait(300);await shot('owner-claims-empty');note(/Nothing to decide/.test(await text()),'owner empty state '+tag);
    await page.evaluate(()=>{window.__mode='error';qclaimvForget();qcsRepaint(true);});await wait(300);await shot('owner-claims-error');note(/Claims not read/.test(await text()),'owner error state '+tag);

    // the vendor page section
    await page.evaluate(()=>window.__vendor('afnan',''));await wait(300);await shot('vendor-section-owner');
    let v=await page.evaluate(()=>document.getElementById('vna-page').innerText);note(/CL-3/.test(v)&&/Rs/.test(v)&&/Print/.test(v),'vendor page (owner): claims with amounts and Print '+tag);
    note(await page.evaluate(()=>{var b=document.querySelectorAll('.vna-claims button[data-a=claimprint]');return b.length===5&&[].every.call(b,x=>x.className==='vna-btn'&&x.getBoundingClientRect().left>=document.querySelector('.vna-claims').getBoundingClientRect().left);}),'vendor page: Print is a normal secondary button, 5 rows '+tag);
    await page.evaluate(()=>window.__vendor('mustafa',''));await wait(300);await shot('vendor-section-accounts');
    v=await page.evaluate(()=>document.getElementById('vna-page').innerText);note(/CL-3/.test(v)&&!/Rs\s?\d/.test(v)&&/Amounts are for the owners/.test(v),'vendor page (Accounts): claims, no amounts '+tag);
    await page.evaluate(()=>window.__vendor('afnan','empty'));await wait(300);await shot('vendor-section-empty');note(/No claims for this vendor/.test(await page.evaluate(()=>document.getElementById('vna-page').innerText)),'vendor page empty state '+tag);
    await page.evaluate(()=>window.__vendor('afnan','error'));await wait(300);await shot('vendor-section-error');note(/No connection/.test(await page.evaluate(()=>document.getElementById('vna-page').innerText))&&await page.evaluate(()=>!!document.querySelector('.vna-claims .vna-claims-err[role=alert] button[data-a=again]')),'vendor page error state '+tag);
    note(errs.length===0,'no console error '+tag+(errs.length?': '+errs.slice(0,3).join(' | '):''));
    await ctx.close();
  }
  await browser.close();server.close();
  console.log(results.join('\n'));
  console.log(fails?'\n'+fails+' FAILED':'\nall '+results.length+' checks passed');
  process.exit(fails?1:0);
})().catch(e=>{console.error(e);process.exit(2);});

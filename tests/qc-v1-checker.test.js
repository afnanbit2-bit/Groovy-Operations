/* QC flow v1, the checker's screens (js/qc-v1-checker.js). The REAL writers run over the fake store of tests/qc-m0-fs.js with the made-up floor of tests/e2e-qc/screens-seed.js, a real
   tree (tests/ph-dom.js) and a fake PIN server. Every press is a press of a button of the page; the result is read from the store, not from a toast. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite}=require('./harness.js'),domkit=require('./ph-dom.js');
const {makeStore,clone}=require('./qc-m0-fs.js');
const {installLive}=require('./qc-m1-fs.js');
const {makeDevice,CLOCK}=require('./qc-m0-kit.js');
const {buildSeed,PEOPLE}=require('./e2e-qc/screens-seed.js');
const J=JSON.stringify,ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const tick=n=>new Promise(r=>setTimeout(r,n||0));
const until=async(f,what)=>{for(let i=0;i<400;i++){if(f())return true;await tick(2);}throw new Error('waited too long for '+what);};
const b64u=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']]};
const PINS={haris:'4821',rida:'7350',shahmeer:'5566',basit:'2683'};
const open=[];

// one signed-in page. on: the switch.
async function page(S,user,o){
  o=Object.assign({on:true},o);
  const dev=makeDevice(S,user,user+(o.tag||''),{page:'qc-dept',mut:o.on?ON:{},extraFiles:['js/ph-i18n.js','js/qc-shared.js','js/qc-confirms.js','js/qc-flow.js','js/qc-v1-write.js','js/qc-v1-pin.js']});
  const ctx=dev.app.ctx,dom=domkit.install(ctx),posts=[],ss={};
  const mk=ctx.document.createElement;
  ctx.document.createElement=t=>{const n=mk(t);n.blur=()=>{if(ctx.document.__active===n)ctx.document.__active=null;};n.contains=x=>{for(let p=x;p;p=p.parentNode)if(p===n)return true;return false;};n.insertBefore=(x,r)=>{n.appendChild(x);n.children.splice(n.children.indexOf(x),1);n.children.splice(n.children.indexOf(r),0,x);return x;};Object.defineProperty(n,'isConnected',{get(){for(let p=n;p;p=p.parentNode)if(p===dom.body)return true;return false;}});return n;};
  const ls={};ctx.document.addEventListener=(t,f)=>{(ls[t]=ls[t]||[]).push(f);};ctx.document.removeEventListener=(t,f)=>{ls[t]=(ls[t]||[]).filter(x=>x!==f);};
  Object.assign(ctx,{setTimeout,clearTimeout,setInterval:(f,n)=>{const t=setInterval(f,n);t.unref();return t;},clearInterval,location:{hash:''},history:{replaceState(){}},USER_DEFS:[],
    sessionStorage:{getItem:k=>k in ss?ss[k]:null,setItem(k,v){ss[k]=String(v);},removeItem(k){delete ss[k];}}});
  installLive(S,dev.fsst,ctx);
  ctx.auth={currentUser:{uid:'u-'+user,getIdToken:async()=>'tok'}};
  ctx.fetch=async(url,q)=>{
    const b=JSON.parse(q.body),p=Object.values(PEOPLE).find(x=>x.employeeId===b.employeeId),ok=b.pin===PINS[p.displayName.toLowerCase()];
    posts.push({who:p.displayName,ok});
    const s=b64u({employeeId:p.employeeId,name:p.displayName,role:p.role,station:user,iat:CLOCK.t,exp:CLOCK.t+300000})+'.t'+posts.length;
    return ok?{ok:true,status:200,json:async()=>({ok:true,stamp:s,expiresAt:CLOCK.t+300000})}:{ok:false,status:401,json:async()=>({code:'wrong'})};
  };
  ctx.window.showPage=id=>{ctx.currentPage=id;if(id==='qc-dept')ctx.qcdRenderPage(dom.main);};
  ['js/qc-dept.js','js/qc-live.js','js/qc-v1-ui.js','js/qc-v1-checker.js'].concat(o.files||[]).forEach(f=>vm.runInContext(read(f),ctx,{filename:f}));
  await dev.refresh();
  const R=c=>dev.app.run(c),norm=t=>String(t).replace(/[\u0600-\u06ff][\u0600-\u06ff\s]*/g,'').trim();   // a button is named by its English words
  // only what is really in front of the person: nothing inside a hidden part
  const seen=(root)=>{const out=[];(function w(n){if(n.nodeType!==1||n.hidden)return;out.push(n);n.children.forEach(w);})(root||dom.body);return out;};
  const label=b=>norm(b.getAttribute('aria-label')||b.textContent);
  const P={dev,ctx,dom,R,posts,S,ls,calls:[],
    text:()=>{let s='';(function w(n){if(n.nodeType===3){s+=n.nodeValue;return;}if(n.hidden)return;if(n._text)s+=n._text;n.children.forEach(w);s+=' ';})(dom.body);return s.replace(/\s+/g,' ');},
    btns:t=>seen().filter(n=>n.tagName==='BUTTON'&&(t instanceof RegExp?t.test(label(n))||t.test(norm(n.textContent)):label(n)===t||norm(n.textContent)===t)),
    press(t,i){const l=P.btns(t);if(!l.length)throw new Error('no button '+t+' in: '+P.text().slice(0,900));const b=l[i||0];if(b.disabled)throw new Error('button off: '+t);dom.click(b);return b;},
    id:i=>ctx.document.getElementById(i),
    type(i,v){const n=typeof i==='string'?P.id(i):i;if(!n)throw new Error('no field '+i+' in '+P.text().slice(0,500));n.value=String(v);(n._ls.input||[]).forEach(f=>f({target:n}));},
    pick(n,v){n.value=v;(n._ls.change||[]).forEach(f=>f({target:n}));},
    selects:()=>seen().filter(n=>n.tagName==='SELECT'),inputs:()=>seen().filter(n=>n.tagName==='INPUT'),
    key:k=>(ls.keydown||[]).slice().forEach(f=>f({key:k,preventDefault(){},stopPropagation(){}})),
    box:()=>seen().filter(n=>/\bqcs-pin\b/.test(n.className)).length,
    alerts:()=>seen().filter(n=>n.getAttribute('role')==='alert').map(n=>norm(n.textContent)).filter(Boolean),
    busy:()=>R('_qcs.saving'),
    async go(s,a){R('qcsGo('+J(s)+','+J(a||'')+')');await until(()=>!/Reading…|Reading the bundle|Reading the log/.test(P.text()),s+' '+(a||'')+' to be read: '+P.text().slice(0,200));},
    // after a save was pressed: name (first time), digits, and the end of the save
    async pin(who,digits){await until(P.box,'the PIN box: '+P.text().slice(0,300));if(P.btns(who).length)P.press(who);(digits||PINS[who.toLowerCase()]).split('').forEach(P.key);P.key('Enter');if(!digits)await P.done();},
    async done(){await until(()=>!P.busy()&&!P.box(),'the save to end');await tick(5);},
    toasts:()=>dev.app.state.toasts.slice()
  };
  // the exact calls: each writer is wrapped, then run for real
  ['phQcStartReceiving','phQcAddLot','phQcAsk','phQcVoidLot'].forEach(f=>{ctx.__w=(n,a)=>P.calls.push({f:n,a:clone(a)});R(f+'=(function(o){return function(){__w("'+f+'",Array.prototype.slice.call(arguments));return o.apply(this,arguments);};})('+f+');');});
  ['qcRecord','qcResolveRework','qcUndoRework'].forEach(f=>R('window.'+f+'=(function(o){return function(){__w("'+f+'",Array.prototype.slice.call(arguments));return o.apply(this,arguments);};})(window.'+f+');'));
  if(o.on){ctx.currentPage='qc-dept';ctx.qcdRenderPage(dom.main);await until(()=>R(o.ready||"qcsData().state==='ok'"),'the department');}
  open.push(P);
  return P;
}
const CHECKS=[2,3,4,5,6,8];
function allOk(P,except){CHECKS.forEach(n=>{const seg=P.dom.all(P.dom.body,x=>x.getAttribute&&x.getAttribute('aria-label')==='Check '+n)[0];P.dom.click(seg.children[except&&except.indexOf(n)>-1?1:0]);});}
function measure(P,i,a,b){P.type('qcsck-ms-'+i,a);P.type('qcsck-ma-'+i,b);}
const segBtn=(P,lab,t)=>{const g=P.dom.all(P.dom.body,x=>x.getAttribute&&x.getAttribute('aria-label')===lab);return g.map(x=>x.children.find(b=>b.textContent===t));};

module.exports=async function(){
  const s=suite('qc-v1-checker');
  const eq=(n,a,b)=>s.ok(n,J(a)===J(b),J(a)+' wanted '+J(b));
  CLOCK.frozen=false;
  const seed=await buildSeed(CLOCK.t),POS=seed.pos;
  const fresh=()=>{const S=makeStore();Object.keys(seed.docs).forEach(k=>S.put(k,clone(seed.docs[k])));return S;};
  const tickets=(S,po)=>S.colKeys('bundles').map(S.get).filter(b=>b.poId===po).sort((a,b)=>a.bundleNumber-b.bundleNumber);
  const lotsOf=(S,po)=>S.colKeys('po_qc_lots').map(k=>Object.assign(S.get(k),{id:k.split('/')[1]})).filter(l=>l.poId===po);
  const live=(S,po)=>lotsOf(S,po).filter(l=>l.status==='live');
  const H=POS.halfCounted,RS=POS.readyToSort,RW=POS.inRework;

  s.section('switch off');
  {
    const S=fresh(),P=await page(S,'qcteam',{on:false}),r0=P.dev.fsst.reads;
    P.ctx.currentPage='qc-dept';P.ctx.qcdRenderPage(P.dom.main);await tick(20);
    s.ok('nothing of these screens is drawn',P.dom.all(P.dom.body,n=>/\bqcs/.test(n.className)).length===0);
    s.ok('a screen cannot be opened',P.R("qcsGo('ck-home')")===false&&P.R("qcsGo('ck-sort','PO-1103')")===false);
    eq('no writer ran',P.calls,[]);s.ok('and no bundle was read for them',!P.dev.fsst.readLog.bundles,J([r0,P.dev.fsst.readLog]));
  }

  s.section('ck-home');
  {
    const S=fresh(),P=await page(S,'qcteam');
    await until(()=>!/Reading/.test(P.text()),'home');const t=P.text();
    s.ok('the three tiles',/Waiting to be counted/.test(t)&&/In rework now 8 pieces/.test(t)&&/Counted, waiting to sort/.test(t),t.slice(0,500));
    s.ok('a PO to count says bundles and due date',/PO-1102 · EX Hoodie Grey 8 bundles, 4 not counted yet\. (Due|Late)/.test(t),t.slice(0,900));
    s.ok('a PO to sort',/PO-1103 · EX Polo Navy 140 pieces counted, ready to sort/.test(t));
    s.ok('rework',/PO-1104 · EX Crew Tee White 8 pieces in rework/.test(t));
    s.ok('nothing of packing or managers',!/STN|carton|Close short|PINs/i.test(t));
    P.press('Count bundles '+H);s.ok('opens the PO',P.R("qcsHere('ck-recv')&&_qcs.arg")===H);
    await P.go('ck-home');P.press('Sort '+RS);s.ok('opens the sort',P.R("qcsHere('ck-sort')&&_qcs.arg")===RS);
    await P.go('ck-home');P.press('Rework '+RW);s.ok('opens the rework',P.R("qcsHere('ck-rework')&&_qcs.arg")===RW);
    for(const x of['ck-recv','ck-bundle','ck-sort','ck-rework']){await P.go(x);s.ok(x+' without a PO offers real work',P.btns(/PO-1\d\d\d|^Count B-/).length>0,P.text().slice(0,300));}
  }

  s.section('ck-recv');
  {
    const S=fresh(),P=await page(S,'qcteam'),N=POS.notStarted;
    await P.go('ck-recv',N);
    s.ok('not started: start first, nothing to open',P.btns('Start receiving').length===1&&P.btns(/^Open B-/).length===0);
    await P.go('ck-bundle',N+'/'+tickets(S,N)[0].bundleNumber);s.ok('the count screen offers the start too',P.btns('Start receiving').length===1&&!P.id('qcsck-n'));
    await P.go('ck-recv',N);P.press('Start receiving');await P.pin('Haris');
    eq('the call',[P.calls[0].f,P.calls[0].a[0],P.calls[0].a[1].pin.employeeId],['phQcStartReceiving',N,PEOPLE.haris.employeeId]);
    s.ok('started in the store',typeof S.get('pos/'+N).qcStartedAt==='number');
    s.ok('the bundles open now',P.btns(/^Open B-/).length===tickets(S,N).length,P.text().slice(0,400));

    await P.go('ck-recv',H);const tk=tickets(S,H),t=P.text();
    s.ok('status per bundle',/Stopped: count wrong/.test(t)&&(t.match(/Counted B-|Counted \S* ?See/g)||[1]).length>0&&P.btns(/^Open B-/).length===4&&P.btns(/^See B-/).length===4);
    s.ok('no close button for a checker',P.btns(/close short|^close/i).length===0);
    const w=tk.slice(4);                         // L L XL + one M: the four not counted
    const zs=w[0].size,same=w.filter(b=>b.size===zs);
    const fill=(z,n,nos)=>{P.pick(P.id('qcsck-sz-size'),z);P.type('qcsck-sz-n',n);P.type('qcsck-sz-nos',nos);};
    const say=()=>P.alerts().join(' | ');
    P.press('Save lot by size');s.ok('no size',/Choose the size/.test(say()),say());
    fill(zs,12,'');P.press('Save lot by size');s.ok('no numbers: refused before the PIN',/A lot with none is refused/.test(say())&&!P.box());
    fill(zs,12,'B-'+tk[0].bundleNumber);P.press('Save lot by size');s.ok('a counted bundle is refused',/counted already/.test(say()),say());
    const other=w.find(b=>b.size!==zs);fill(zs,12,String(other.bundleNumber));P.press('Save lot by size');s.ok('a ticket of another size',/says size/.test(say()),say());
    fill(zs,12,same[0].bundleNumber+' b-'+same[0].bundleNumber);P.press('Save lot by size');s.ok('a number typed twice',/typed twice/.test(say()));
    fill(zs,20,'B-'+w[0].bundleNumber+', X9');P.press('Save lot by size');s.ok('a bundle without ticket needs its pieces typed',/Type how many pieces are in/.test(say()),say());
    P.type('qcsck-per-'+w[0].bundleNumber,12);P.type('qcsck-per-x9',7);P.press('Save lot by size');s.ok('a sum that is not the total is refused, never split',/add up to 19, but you typed 20/.test(say()),say());
    eq('nothing was called',P.calls.length,1);
    P.type('qcsck-per-x9',8);P.press('Save lot by size');s.ok('a number on no ticket is not saved just so',/X9 is on no ticket of this PO/.test(say())&&!P.box(),say());
    P.press('Ticket lost');P.press('Save lot by size');s.ok('a lost ticket needs its reason',/Write why the ticket is missing, at least 5/.test(say())&&!P.box(),say());
    s.ok('it says whose PIN is accepted',/Only the QC manager's PIN is accepted for this, on the QC Team station/.test(P.text()));
    P.type('qcsck-sz-why','torn off in washing');P.press('Save lot by size');await P.pin('Haris');s.ok('a checker is refused, and nothing is saved',/Only the QC manager can count a bundle whose ticket was lost/.test(say())&&live(S,H).filter(x=>x.total===20).length===0,say());
    P.press('Save lot by size');await until(P.box,'box');P.dom.click(P.dom.byClass(P.dom.byClass(P.dom.body,'qcs-pin')[0],'qcs-pinwho')[0].children.find(n=>n.tagName==='BUTTON'));await P.pin('Shahmeer');
    const c=P.calls[P.calls.length-1],l=live(S,H).filter(x=>x.total===20)[0];
    eq('the call',[c.f,c.a[0],c.a[1],c.a[2].pin.employeeId,c.a[2].checks===undefined],['phQcAddLot',H,{sizes:{[zs]:20},bundles:[{id:String(w[0].bundleNumber),size:zs,qty:12},{id:'X9',size:zs,qty:8,noTicket:true,noTicketReason:'torn off in washing'}]},PEOPLE.shahmeer.employeeId,true]);
    s.ok('the lot is in the store, by the person',!!l&&/Shahmeer/.test(l.byName),J(P.alerts()));
    s.ok('the bundle without a ticket shows',/No ticket/.test(P.text()));

    s.ok('asking is open while nobody asked',P.btns('Ask the QC manager to close').length===1);
    P.press(/^Ask the QC manager to close/);await until(P.box,'box');P.dom.click(P.dom.byClass(P.dom.byClass(P.dom.body,'qcs-pin')[0],'qcs-pinwho')[0].children.find(n=>n.tagName==='BUTTON'));await P.pin('Haris');
    const q=S.get('pos/'+H).qcAsk,c2=P.calls[P.calls.length-1];
    eq('the ask',[c2.f,c2.a[0],c2.a[1]],['phQcAsk',H,{recv:q.recv,want:96}]);
    s.ok('it shows as asked and cannot be pressed again',/The QC manager is asked/.test(P.text())&&P.btns(/^Ask the QC manager to close/).length===0);
  }

  s.section('ck-bundle');
  {
    const S=fresh(),P=await page(S,'qcteam'),tk=tickets(S,H),b=tk[4],arg=H+'/'+b.bundleNumber,sv=()=>P.press('Save bundle'),say=()=>P.alerts().join(' | '),n0=live(S,H).length;
    await P.go('ck-bundle',arg);
    s.ok('the count is not filled in',P.id('qcsck-n').value===''&&/It is not filled in for you/.test(P.text()));
    sv();s.ok('no count',/Type how many pieces/.test(say()));
    P.type('qcsck-n',0);sv();s.ok('zero',/empty bundle/.test(say()));
    P.type('qcsck-n',b.units+1);sv();s.ok('over the ticket: a reason first',/Write why there are more pieces than on the ticket/.test(say())&&/Only the QC manager's PIN is accepted for extra pieces/.test(P.text()),say());
    P.type('qcsck-n',b.units);sv();s.ok('an unanswered check is asked for, never failed by itself',/Answer check 2, 3, 4, 5, 6, 7, 8 before/.test(say()),say());
    allOk(P);sv();s.ok('the measurement is needed',/Answer check 7 before/.test(say()),say());
    measure(P,0,'20','21');s.ok('1 inch over is inside',/Inside 1 inch/.test(P.text()));
    measure(P,0,'20','21.1');s.ok('1.1 over is not',/Over the chart by 1\.1 in/.test(P.text()));
    sv();s.ok('a failed check needs a note',/Check 7 is not OK: write what is wrong/.test(say()),say());
    measure(P,0,'20','19');s.ok('1 inch under is inside',/Inside 1 inch/.test(P.text()));
    eq('no PIN box and no call so far',[P.box(),P.calls.length],[0,0]);
    // cancel, wrong PIN, double click
    sv();await until(P.box,'box');P.key('Escape');await P.done();eq('cancel saves nothing',[P.calls.length,live(S,H).length],[0,n0]);s.ok('and keeps what was typed',P.id('qcsck-n').value===String(b.units));
    const btn=P.btns('Save bundle')[0];P.dom.click(btn);P.dom.click(btn);await until(P.box,'box');eq('a double click opens one box',P.box(),1);
    await P.pin('Haris','9999');await until(()=>/Wrong PIN/.test(P.text()),'wrong');eq('a wrong PIN saves nothing',P.calls.length,0);
    await P.pin('Haris');
    const c=P.calls[0],o=c.a[2],okc={ok:true};
    eq('the call',[P.calls.length,c.f,c.a[0],c.a[1],o.pin.employeeId,o.checks],[1,'phQcAddLot',H,{sizes:{[b.size]:b.units},bundles:[{id:String(b.bundleNumber),size:b.size,qty:b.units}]},PEOPLE.haris.employeeId,
      [{bundle:String(b.bundleNumber),checks:{count:okc,size_article:okc,shade:okc,stitching:okc,fabric:okc,shape:okc,measured_pieces:{ok:true,measures:[{spec:20,actual:19}]},print:okc}}]]);
    s.ok('the lot id is fixed by the form',typeof o.now==='number'&&/^[a-z0-9]{4}$/.test(o.rand)&&live(S,H).length===n0+1);
    s.ok('saved: the next step is there',/Counted: 12 pieces/.test(P.text())&&P.btns(/^Next bundle: B-/).length===1&&P.btns(/^Sort \d+ pieces/).length===1,P.text().slice(0,500));
    P.press(/^Next bundle: B-/);s.ok('the next bundle is empty again',P.id('qcsck-n').value==='');

    // a wrong count and a failed check: note, fault, doubt
    const b2=tk[5];P.type('qcsck-n',b2.units-1);allOk(P,[4]);measure(P,0,'20','20');
    s.ok('a short count says what will happen',/1 less than the ticket/.test(P.text()));
    sv();s.ok('the note of check 4',/Check 4 is not OK/.test(say()),say());
    P.type('qcsck-note-stitching','open seam at the neck');sv();s.ok('two checks failed: the fault is asked',/Choose the fault type/.test(say()),say());
    P.pick(P.selects()[0],'other');sv();s.ok('other needs its text',/write what it was/.test(say()),say());
    P.type(P.inputs().filter(n=>n.placeholder==='What was it?')[0],'seam and one missing');sv();await P.pin('Haris');
    const k=P.calls[1].a[2].checks[0];
    eq('the answer sheet',[k.checks.count,k.checks.stitching,k.fault],[{ok:false,note:'counted 11, the ticket says 12'},{ok:false,note:'open seam at the neck'},{type:'other',text:'seam and one missing'}]);
    s.ok('shown as stopped, and honest that nobody is rung',/Stopped: count wrong, 11 of 12/.test(P.text())&&/Nobody is told yet: ask the QC manager/.test(P.text())&&P.btns('Ask the QC manager').length===1);

    // void and recount from zero
    P.press('Void this count and recount');P.press('Void this count');s.ok('a reason is needed',/at least 3 characters/.test(say()));
    s.ok('a void keeps the person: nothing else is said',/The history keeps who did it/.test(P.text())&&!/shows the login/.test(P.text()));P.type(P.inputs().slice(-1)[0],'counted only part');P.press('Void this count');await P.pin('Haris');
    const v=P.calls[2];eq('the void',[v.f,v.a[1],v.a[2].pin.employeeId],['phQcVoidLot','counted only part',PEOPLE.haris.employeeId]);
    eq('in the store',S.get('po_qc_lots/'+v.a[0]).status,'void');
    s.ok('the form is back, from zero',P.id('qcsck-n')&&P.id('qcsck-n').value==='',P.text().slice(0,300));
    allOk(P);measure(P,0,'20','20');P.type('qcsck-n',12);
    const seg=segBtn(P,'In doubt','In doubt')[0];P.dom.click(seg);sv();s.ok('in doubt needs a fault',/Choose the fault type/.test(say()));
    P.pick(P.selects()[0],'shade');P.press('Measure another');measure(P,1,'28','28.5');sv();await P.pin('Haris');
    const d=P.calls[3].a[2].checks[0];eq('doubt, its fault and two measurements',[d.doubt,d.fault,d.checks.measured_pieces.measures.length],[true,'shade',2]);
    s.ok('a new count is a new lot',P.calls[3].a[2].rand!==P.calls[1].a[2].rand||P.calls[3].a[2].now!==P.calls[1].a[2].now);

    // a lost answer: the retry finds the same lot
    const b3=tk[6];await P.go('ck-bundle',H+'/'+b3.bundleNumber);P.type('qcsck-n',b3.units);allOk(P);measure(P,0,'20','20');
    P.R("phQcAddLot=(function(o){var n=0;return async function(){var r=await o.apply(this,arguments);return n++?r:{ok:false,code:'failed',error:'The network dropped.'};};})(phQcAddLot)");
    P.R("qcsRepaint=(function(o){return function(f){return f?o(f):true;};})(qcsRepaint)");   // the live update did not arrive yet
    sv();await P.pin('Haris');eq('a lost answer: found on the server, one call, one lot',[P.calls.filter(x=>x.f==='phQcAddLot').length,live(S,H).filter(l=>l.bundles.some(x=>x.id===String(b3.bundleNumber))).length,say()],[4,1,'']);
    s.ok('and it says so',P.toasts().some(t=>/saved already\. Nothing was added twice/.test(t)),J(P.toasts().slice(-3)));
  }
  {
    // the id of a count: the same for the same contents, new when they change; a count that was voided meanwhile is no success
    const S=fresh(),P=await page(S,'qcteam'),b=tickets(S,H)[4],say=()=>P.alerts().join(' | '),ids=()=>P.calls.filter(x=>x.f==='phQcAddLot').map(x=>x.a[2].now+x.a[2].rand),mine=()=>lotsOf(S,H).filter(l=>l.bundles.some(x=>x.id===String(b.bundleNumber)));
    await P.go('ck-bundle',H+'/'+b.bundleNumber);P.type('qcsck-n',12);allOk(P);measure(P,0,'20','20');
    P.R("__real=phQcAddLot;phQcAddLot=async function(){__w('phQcAddLot',Array.prototype.slice.call(arguments));return{ok:false,code:'failed',error:'The network dropped.'};}");
    P.press('Save bundle');await P.pin('Haris');s.ok('not there: Not saved, after asking',/Not saved\. The server was asked and it is not there/.test(say()),say());
    P.press('Save bundle');await P.pin('Haris');P.type('qcsck-n',11);P.press('Save bundle');await P.pin('Haris');
    s.ok('same contents, same id; other contents, another id',ids()[0]===ids()[1]&&ids()[2]!==ids()[1],J(ids()));
    P.R("qcsRepaint=(function(o){return function(f){return f?o(f):true;};})(qcsRepaint);phQcAddLot=async function(){await __real.apply(this,arguments);return{ok:false,code:'failed',error:'The network dropped.'};};__gd=getDoc;getDoc=async function(){throw new Error('offline');}");
    P.press('Save bundle');await P.pin('Haris');s.ok('cannot be asked: not known, never "Not saved"',/It is not known if this was saved/.test(say())&&!/Not saved/.test(say()),say());
    const n=P.calls.length;P.press('Save bundle');await tick(5);s.ok('locked: no PIN, no call',!P.box()&&P.calls.length===n);
    eq('it did arrive',mine().length,1);const k='po_qc_lots/'+mine()[0].id,L=S.get(k);S.put(k,Object.assign({},L,{status:'void'}));
    await tick(20);P.R('qcsRepaint(true)');
    P.R('getDoc=__gd;phQcAddLot=__real');P.press('Check again');await P.done();s.ok('voided meanwhile: said, not a success',/saved before and then voided/.test(say()),say());
    P.press('Save bundle');await P.pin('Haris');eq('saved as a new count',mine().map(l=>l.status).sort(),['live','void']);
  }
  {
    // leaving a short count that is not saved; a PO counted by size; a PO that cannot be read; another spelling
    const S=fresh(),P=await page(S,'qcteam'),b=tickets(S,H)[4],say=()=>P.alerts().join(' | ');
    await P.go('ck-bundle',H+'/'+b.bundleNumber);P.type('qcsck-n',10);s.ok('a short count: what to do, and that nobody is rung',/save it, then ask the QC manager: this screen rings nobody/.test(P.text()));
    P.press('Back to bundles');s.ok('leaving it unsaved warns that nobody is told',/is not saved/.test(P.text())&&/Nobody is told that it is short/.test(P.text())&&P.R("qcsHere('ck-bundle')"));
    P.press('Stay here');eq('the count is still there',P.id('qcsck-n').value,'10');P.type('qcsck-n',0);s.ok('nothing in it: the next step is a button',P.btns('Ask the QC manager').length===1);
    P.press('Ask the QC manager');s.ok('it leads to the question',P.R("qcsHere('ck-recv')")&&P.btns('Ask the QC manager to close').length===1);
    await P.go('ck-bundle',H+'/'+b.bundleNumber);P.type('qcsck-n','');P.press('Back to bundles');s.ok('nothing typed: no question',P.R("qcsHere('ck-recv')"));

    const l=live(S,H)[0],k=l.bundles[0];S.put('po_qc_lots/'+l.id,Object.assign({},l,{bundles:[Object.assign({},k,{id:'0'+k.id})].concat(l.bundles.slice(1))}));await tick(20);await P.go('ck-home');await P.go('ck-recv',H);
    s.ok('a bundle number in another spelling is the same bundle',P.btns(/^See B-/).length===4&&!/No ticket/.test(P.text()),P.text().slice(0,900));

    const x=Object.assign({},l);delete x.bundles;S.put('po_qc_lots/'+l.id,x);await tick(20);await P.go('ck-home');
    s.ok('counted by size: the list says so',new RegExp(H+'[^]*?This PO is counted by size').test(P.text()),P.text().slice(0,900));
    await P.go('ck-recv',H);s.ok('why, and no bundle to open',/Counted by size: finish it by size/.test(P.text())&&!P.btns(/^Open B-/).length&&!P.btns(/Count the next bundle/).length,P.text().slice(0,700));
    await P.go('ck-bundle',H+'/'+b.bundleNumber);s.ok('also not by its address',!P.id('qcsck-n')&&/finish it by size/.test(P.text()));
    await P.go('ck-recv',H);s.ok('no bundle numbers are asked',!P.id('qcsck-sz-nos'));P.pick(P.id('qcsck-sz-size'),b.size);P.type('qcsck-sz-n',5);P.press('Save lot by size');await P.pin('Haris');
    const c=P.calls[P.calls.length-1];eq('the call',[c.f,c.a[1]],['phQcAddLot',{sizes:{[b.size]:5}}]);s.ok('in the store',live(S,H).some(y=>y.total===5&&!(y.bundles||[]).length),say());

    const br=live(S,RS)[0];S.put('po_qc_lots/'+br.id,Object.assign({},br,{sizes:{M:'x'}}));await tick(20);await P.go('ck-home');await tick(20);
    const row=P.R("(function(r){return r&&r.readable;})(qcsData().get('"+RS+"'))");eq('(the PO is unreadable now)',row,false);
    s.ok('home lists it as not read',new RegExp('Not read: '+RS).test(P.text()),P.text().slice(0,500));
    await P.go('ck-recv');s.ok('the list too',new RegExp('Not read: '+RS).test(P.text()));await P.go('ck-recv',RS);s.ok('the PO: not read, never 0',/Not read/.test(P.text())&&!/Cut 0/.test(P.text()),P.text().slice(0,500));
    // closed short: said so, and nothing reads as still to come
    const cr=S.colKeys('po_qc_recon').find(k=>k.endsWith('/'+H)),rr=S.get(cr),shut=Date.now();S.put(cr,Object.assign({},rr,{status:'closed',closedAt:shut,closedByName:'Manager B',overrides:[{kind:'close_short',at:shut,reason:'never came',cause:'other'}]}));await tick(20);await P.go('ck-home');await P.go('ck-recv',H);
    s.ok('a PO closed short says so, by whom and why',/This PO is closed\s*Closed \d+ short\. Closed on [^.]* by Manager B\..* Reason: never came\./.test(P.text())&&/Never came/.test(P.text())&&!/Waiting|so far|to go/.test(P.text().split('Bundles in: receive')[1]||'Waiting'),P.text().slice(0,900));
  }
  {
    // offline; a lot of another login; two people on one bundle
    const S=fresh(),P=await page(S,'qcteam'),Q=await page(S,'haris'),b=tickets(S,H)[4],arg=H+'/'+b.bundleNumber;
    for(const X of[P,Q]){await X.go('ck-bundle',arg);X.type('qcsck-n',12);allOk(X);measure(X,0,'20','20');}
    P.dev.nav.onLine=false;P.press('Save bundle');await tick(5);s.ok('offline: nothing saved, no PIN asked',/No connection\. Nothing was saved/.test(P.alerts().join())&&!P.box()&&!P.calls.length);P.dev.nav.onLine=true;
    P.press('Save bundle');await until(P.box,'P');Q.press('Save bundle');await until(Q.box,'Q');
    await Q.pin('Haris');await P.pin('Rida');
    eq('two people, one bundle: one count',live(S,H).filter(l=>l.bundles.some(x=>x.id===String(b.bundleNumber))).length,1);
    await until(()=>/Counted: 12 pieces/.test(P.text()),'the other count to show');s.ok('the second person sees whose count it is',/By Haris/.test(P.text()),P.text().slice(0,400));
    s.ok('and cannot void the count of another login, with who can',/Only the QC manager can void this one/.test(P.text())&&!P.btns('Void this count and recount').length&&P.btns('Void with the QC manager\'s PIN').length===1);
    await P.go('ck-bundle',H+'/9999');s.ok('an unknown bundle: a sentence and a way back',/No ticket for B-9999/.test(P.text())&&P.btns('Back to bundles').length===1);
  }

  s.section('ck-sort');
  {
    const S=fresh(),P=await page(S,'qcteam'),say=()=>P.alerts().join(' | '),D=()=>S.get('pos/'+RS).qcDispositions||[];
    await P.go('ck-sort',RS);
    s.ok('a card per size with the pieces that wait',/Size S · 40 pieces/.test(P.text())&&/Size M · 65 pieces/.test(P.text())&&/Size L · 35 pieces/.test(P.text()));
    s.ok('no rate or vendor is shown',!/\bRs\b|vendor/i.test(P.text()));
    P.press('Save sort · size M');s.ok('nothing chosen',/Choose Passed, Rework or B-stock first/.test(say()));
    P.press('Some pieces of size M go another way');P.press('Some pieces of size M go another way');
    const seg=(z,i,t)=>P.dom.click(segBtn(P,'Where this group of size '+z+' goes',t)[i]);
    seg('M',0,'Passed');P.type('qcsck-g-M-1',70);s.ok('too many',/too many pieces/.test(P.text()));P.type('qcsck-g-M-1',3);P.type('qcsck-g-M-2',2);
    s.ok('the rest works itself out',/Size M · 60 pieces/.test(P.text()));
    seg('M',1,'Rework');P.press('Save sort · size M');s.ok('the rework kind is asked',/Choose the rework kind/.test(say()),say());
    let sel=P.selects();P.pick(sel[1],'washing');P.press('Save sort · size M');s.ok('the fault is asked',/Choose the fault type/.test(say()),say());
    P.pick(sel[0],'fabric');seg('M',2,'B-stock');P.pick(P.selects()[2],'other');P.press('Save sort · size M');s.ok('other needs its text',/Write what the fault was/.test(say()),say());
    P.type(P.inputs().filter(n=>n.placeholder==='What was it?').pop(),'burn mark');
    eq('no call yet',P.calls.length,0);const was=P.R('_qcSize');
    const sb=P.btns('Save sort · size M')[0];P.dom.click(sb);P.dom.click(sb);await P.pin('Haris');
    const c=P.calls[0];eq('the call',[P.calls.length,c.f,c.a[0],c.a[1].pin.employeeId,c.a[1].fault],[1,'qcRecord',RS,PEOPLE.haris.employeeId,{washing:'fabric',bstock:{type:'other',text:'burn mark'}}]);
    eq('the rows in the store',D().map(r=>[r.size,r.kind,r.qty,r.fault||'',r.faultText||'',r.emp]),[['M','passed',60,'','',PEOPLE.haris.employeeId],['M','washing',3,'fabric','',PEOPLE.haris.employeeId],['M','bstock',2,'other','burn mark',PEOPLE.haris.employeeId]]);
    eq('the five hidden boxes are gone and the size is put back',[P.id('qc-in-passed'),P.R('_qcSize')],[null,was]);
    await until(()=>!P.btns('Save sort · size M').length,'size M to leave the list');
    s.ok('the size is off the list, said once',!/Save sort · size M/.test(P.text())&&P.toasts().filter(t=>/Disposition recorded/.test(t)).length===0&&P.toasts().some(t=>/Size M sorted: 65 pieces/.test(t)),J(P.toasts().slice(-3)));
    // a refusal of the writer: someone else sorted the pieces meanwhile
    P.R("qcsRepaint=(function(o){return function(f){return f?o(f):true;};})(qcsRepaint)");
    const po=S.get('pos/'+RS);po.qcDispositions.push({id:'X',dispId:'X',size:'S',kind:'passed',qty:30,by:'Rida',ts:'2026-12-17T04:00:00.000Z'});S.put('pos/'+RS,po);
    seg('S',0,'Passed');P.press('Save sort · size S');await P.pin('Haris');
    s.ok('the writer\'s refusal in its own words',/Only 10 pcs of size S are waiting for QC now \(you entered 40\)/.test(say()),say());eq('nothing was added',D().length,4);
    // a lost answer: it was saved, the page heard an error
    await P.go('ck-sort',RS);P.R("runTransaction=(function(o){return async function(d,f){await o(d,f);runTransaction=o;throw Object.assign(new Error('deadline'),{code:'unavailable'});};})(runTransaction)");
    segBtn(P,'Where this group of size L goes','Passed').forEach(b=>P.dom.click(b));P.press('Save sort · size L');await P.pin('Haris');
    eq('a lost answer: found in the store, not saved twice',[D().filter(r=>r.size==='L').length,P.alerts().length],[1,0]);
    // the answer is lost and the PO cannot be read either
    await P.go('ck-sort',RS);P.R("runTransaction=async function(){throw Object.assign(new Error('deadline'),{code:'unavailable'});};__gd=getDoc;getDoc=async function(){throw new Error('offline');}");
    seg('S',0,'Passed');P.press('Save sort · size S');await P.pin('Haris');
    s.ok('not known: it says so, and is locked',/It is not known if this was saved/.test(say())&&!/Not saved/.test(say()),say());
    P.R("getDoc=async function(r){const x=await __gd(r),d=x.data();d.qcDispositions=d.qcDispositions.concat({id:'Z',dispId:'QCD-'+(_qcsNow()+5)+'-zzzz',size:'S',kind:'passed',qty:10,emp:'"+PEOPLE.haris.employeeId+"'});return{exists:function(){return true;},data:function(){return d;},metadata:{fromCache:false}};}");
    P.press('Check again');await P.done();s.ok('the same person, the same pieces, saved on another PC: not ours',/The server was asked and it is not there/.test(say()),say());
    P.R("getDoc=async function(){throw new Error('offline');}");P.press('Save sort · size S');await P.pin('Haris');
    P.R('getDoc=__gd');P.press('Check again');await P.done();s.ok('asked again: it is not there',/The server was asked and it is not there/.test(say()),say());
    // more pieces wait than when the choice was made
    const p2=S.get('pos/'+RS);p2.qcDispositions=p2.qcDispositions.filter(r=>r.id!=='X');S.put('pos/'+RS,p2);await tick(20);P.R('qcsRepaint(true)');
    s.ok('the number of pieces changed: the choice is cleared, and said',/Choose again: 40 wait now, not 10/.test(P.text()),P.text().slice(0,900));const n9=P.calls.length;P.press('Save sort · size S');s.ok('so nothing is passed unseen',/Choose Passed, Rework or B-stock first/.test(say())&&P.calls.length===n9);
    eq('showToast is given back',P.R('/heard/.test(String(showToast))'),false);
  }

  s.section('ck-rework');
  {
    const S=fresh(),P=await page(S,'qcteam'),say=()=>P.alerts().join(' | '),D=()=>S.get('pos/'+RW).qcDispositions;
    await P.go('ck-rework',RW);
    s.ok('pieces by size and kind with their fault',/Size S · 3 pieces · Rafu 3 Stitching/.test(P.text())&&/Size L · 3 pieces · Alteration 3 Other: sleeve sewn inside out/.test(P.text()),P.text().slice(0,900));
    P.press('Fixed, size S Rafu');s.ok('how many',/Type how many pieces/.test(say()));
    P.type('qcsck-rw-S-rafu',9);P.press('Fixed, size S Rafu');s.ok('more than there are',/Only 3 pieces/.test(say()));
    P.type('qcsck-rw-S-rafu',2);const n0=D().length;P.press('Fixed, size S Rafu');await P.pin('Haris');
    let a=P.calls[0].a;eq('fixed: the call',[P.calls[0].f,a[0],a[1],a[2].size,a[2].from,a[2].fixed,a[2].failed,/^RWR-\d{13}-[a-z0-9]{4}$/.test(a[2].opId),a[2].fault===undefined],['qcResolveRework',RW,null,'S','rafu',2,0,true,true]);
    eq('in the store',D().slice(n0).map(r=>[r.kind,r.qty,r.size]),[['rework_to_barcode',2,'S']]);
    P.type('qcsck-rw-L-alteration',1);P.press('Failed, size L Alteration');P.press('Save 1 as failed');s.ok('failed needs its fault',/Choose the fault type/.test(say())&&!P.box());
    P.pick(P.selects()[0],'stitching');P.press('Save 1 as failed');await P.pin('Haris');
    a=P.calls[1].a;eq('failed: the call',[a[2].fixed,a[2].failed,a[2].fault],[0,1,'stitching']);eq('it is B-stock',D().slice(-1).map(r=>[r.kind,r.qty,r.fault]),[['rework_to_bstock',1,'stitching']]);
    s.ok('the dialog closed',!/failed rework/.test(P.text().replace(/that fails rework/g,''))||P.btns('Cancel').length===0);
    await until(()=>P.btns(/^Undo Size L · 1 piece/).length===1,'the log: '+P.text().slice(-900));
    P.press(/^Undo Size L · 1 piece/);P.press('Undo this result');s.ok('undo needs 5 characters',/at least 5 characters/.test(say()));
    P.type(P.inputs().slice(-1)[0],'wrong piece');P.press('Undo this result');await P.pin('Haris');
    const u=P.calls[2];eq('undo: the call',[u.f,/^PO-1104-W-/.test(u.a[0]),u.a[1],u.a[2].pin.employeeId],['qcUndoRework',true,'wrong piece',PEOPLE.haris.employeeId]);
    await until(()=>/Undone: wrong piece/.test(P.text()),'the undo in the log');s.ok('both lines stay, the pieces are back',/\(undone\)/.test(P.text())&&/Size L · 3 pieces · Alteration/.test(P.text()),P.text().slice(0,900));
    P.type('qcsck-rw-L-alteration',1);P.press('Failed, size L Alteration');P.press('Cancel');eq('cancel in the dialog',P.calls.length,3);
    // a lost answer, and a result that was undone meanwhile
    P.type('qcsck-rw-S-rafu',1);P.R("runTransaction=(function(o){return async function(d,f){await o(d,f);runTransaction=o;throw Object.assign(new Error('deadline'),{code:'unavailable'});};})(runTransaction)");const nr=D().length;
    P.press('Fixed, size S Rafu');await P.pin('Haris');eq('a lost answer: found, once',[D().length-nr,P.alerts().length,P.toasts().some(t=>/That result was saved already/.test(t))],[1,0,true]);
    P.type('qcsck-rw-L-alteration',1);P.R("runTransaction=(function(o){return async function(d,f){await o(d,f);runTransaction=o;throw Object.assign(new Error('deadline'),{code:'unavailable'});};})(runTransaction);__gd=getDoc;getDoc=async function(){throw new Error('offline');}");
    P.press('Fixed, size L Alteration');await P.pin('Haris');s.ok('not known',/It is not known if this was saved/.test(say()),say());P.press('Failed, size L Alteration');P.pick(P.selects()[0],'stitching');const nc=P.calls.length;P.press('Save 1 as failed');await tick(5);eq('failed is locked too: it is the same save',[P.box(),P.calls.length],[0,nc]);P.press('Cancel');
    const last=D().slice(-1)[0],w=S.get('pos/'+RW);w.qcDispositions.push(Object.assign({},last,{id:'QCV-'+last.id,voidOf:last.dispId,qty:-last.qty}));S.put('pos/'+RW,w);P.R('getDoc=__gd');P.press('Check again');await P.done();s.ok('undone meanwhile: no success',/saved before and then undone/.test(say()),say());
    const Q=await page(S,'haris');await Q.go('ck-rework',RW);s.ok('a result of another login: who can undo it',/Ask the Operations Manager or an owner to undo it/.test(Q.text()));
  }

  s.section('source');
  {
    const src=read('js/qc-v1-checker.js');
    s.ok('no em dash, no login name',!/\u2014/.test(src)&&!/'(haris|qcteam|faizan|shahmeer|mustafa|ammar|afnan|claude|packing)'/.test(src));
  }
  open.forEach(P=>{try{P.R("typeof qclStop==='function'&&qclStop()");}catch(e){}});
  return s;
};
Object.assign(module.exports,{page,PINS,T:{tick,until}});

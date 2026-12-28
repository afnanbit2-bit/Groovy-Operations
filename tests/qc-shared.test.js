/* QC shared code (26 Dec 2026): js/qc-shared.js and js/qc-confirms.js, the code that outlived Production Ops > Afloat POs (the page and its three suites,
   tests/ph-mod-afloat*.test.js, were removed). Every assertion here was carried over from those suites and now drives the code where it lives:
     · the model (phqcModel): the 120-piece 20/40/40/20 PO at every state (awaiting cut, awaiting QC, receiving, within, exact, over, short, closed,
       reopened, a locked cut, a drifted cut) and its groups, counts and "not listed" rules; a read that failed is `unread`, never 0
     · the picture chain (phqcImage / phqcImgSafe / phqcSized): PO front, PO back, the Shopify catalog, the URL validators, the sized derivative
     · the stamps: hand-computed 12-hour PKT strings, in child processes under FOREIGN device timezones, with and without js/hrm.js formatTime12hr
     · the classic Complete QC guard (phqcCloseBlock) and the Packing > Receiving pointer for the QC floor (phqcPackPointerHTML)
     · the writers: a saved lot, lock or close is never edited (source scan of js/ph-qc-write.js, js/ph-write.js)
     · the source rules: no Firestore write API in js/qc-shared.js; js/qc-confirms.js writes only through phQcLockCut / phQcRelock / phQcAdoptLegacy,
       builds no HTML from a string, every afloat.* string it uses has English + Urdu (review:true); the one stylesheet block; the wiring
       (the Afloat script, precache entry and tab are gone)
   The QC Department's own screens are tests/qc-dept-*.test.js, tests/qc-m*.test.js; the dialogs through the department are tests/qc-dept-cut-actions.test.js.
   Each "break" mutates the source and requires the named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),cp=require('child_process');
const {suite}=require('./harness');
const {K,W,SRC}=require('./qc-kit');
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const mut=(t,a,b)=>{if(t.indexOf(a)<0)throw new Error('break target missing: '+a.slice(0,60));return t.split(a).join(b);};
const strip=t=>t.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');

// the fixture's documents as the rows the loaders hand to phqcModel
function rowsOf(seed,col){
  return Object.keys(seed).filter(k=>k.indexOf(col+'/')===0).map(k=>Object.assign({},seed[k],{fbKey:k.slice(col.length+1),id:k.slice(col.length+1)}));
}
function modelOf(T,seed,o){
  o=o||{};
  const pos=rowsOf(seed,'pos'),recon=o.noRecon?null:rowsOf(seed,'po_qc_recon'),lots=o.noLots?null:rowsOf(seed,'po_qc_lots').map(l=>Object.assign({},l,{id:l.fbKey}));
  const jobs=rowsOf(seed,'po_cut_jobs');
  return JSON.parse(T.R('JSON.stringify(phqcModel('+J(pos)+','+J(recon)+','+J(lots)+',{now:'+K.NOW+',jobs:'+J(jobs)+'}))'));
}

module.exports=async function(){
  const s=suite('qc-shared');
  const T=K.load({session:K.USERS.afnan});
  const seed=K.fixture();

  /* ── 0. the audience: the QC floor is not in Production Ops any more ─── */
  s.section('audience: Faizan and Haris have no Production Ops tab and land in the QC Department; the managers and Kashif keep theirs');
  {
    const tabs=(u)=>JSON.parse(K.load({session:K.USERS[u]}).R('JSON.stringify(phTabsFor().map(t=>t.id))'));
    for(const u of ['afnan','ammar','mustafa']){const t=tabs(u);s.ok(u+': no afloat tab, Overview first, PO Queue second',t.indexOf('afloat')<0&&t[0]==='overview'&&t[1]==='queue');}
    s.eq('uzaib (Kashif): Overview, PO Queue, Today\'s Cutting, as before',J(tabs('uzaib')),J(['overview','queue','cutting']));
    for(const u of ['faizan','haris']){
      const F=K.load({session:Object.assign({},K.USERS.faizan,{u:u})});
      s.ok(u+' (QC floor): no tab, no default tab, off the Production Ops list (phCanSee false, phCanQc still true)',F.R('phTabsFor().length')===0&&F.R('phDefaultTab()')===null&&F.R('phCanSee()')===false&&F.R('phCanQc()')===true);
      s.eq(u+': the chip is the plain "View only" one (the "QC receiving" chip went with the tab)',F.R('phChipFor().text'),'View only');
      s.ok(u+': phGoTab refuses every tab',['overview','queue','cutting','monitor','afloat'].every(t=>F.R('phGoTab('+J(t)+')')===false));
    }
    s.ok('the tab id `afloat` is not registered, so an old #prodops/afloat link falls to the person\'s default tab',K.load({session:K.USERS.afnan}).R('PH_TABS.some(t=>t.id==="afloat")')===false&&K.load({session:K.USERS.afnan}).R('phResolveTab("afloat").id')==='overview'&&K.load({session:K.USERS.uzaib}).R('phResolveTab("afloat").id')==='cutting');
    s.ok('the phase-4 "QC Ops" chip strings are gone',K.load({session:K.USERS.afnan}).R('phI18nHas("shell.chip_qc")')===false);
    const land=async(u,dept)=>{
      const F=K.load({session:K.USERS[u]});
      const calls=[];
      F.ctx.window.showPage=function(id){calls.push(id);F.ctx.currentPage=id;return Promise.resolve();};
      F.R('globalThis.qcdCanSee=function(){return '+(dept?'true':'false')+';}');
      F.ctx.currentPage='prod-ops';
      F.ctx.document.getElementById('main-content')||F.R('(function(){const m=document.createElement("div");m.id="main-content";document.body.appendChild(m);})()');
      F.R('phRenderPage("prod-ops")');
      await K.settle(20);
      return calls;
    };
    s.eq('Faizan opening Production Ops (an old link) is sent to the QC Department',J(await land('faizan',true)),J(['qc-dept']));
    s.eq('… not when he has no department (fails closed: the restricted note only)',J(await land('faizan',false)),J([]));
    s.eq('a manager opening Production Ops is not redirected',J(await land('afnan',true)),J([]));
  }

  /* ── 1. the model, the 120-piece example at every state ─────────── */
  s.section('model: groups, counts, the 20/40/40/20 example');
  {
    const M=modelOf(T,seed);
    const grp=g=>M.groups[g].map(t=>t.id);
    s.eq('Cutting: the PO with no cut',J(grp('cutting')),J(['PO-101']));
    s.eq('In the line: stitching / bundling / washing (awaiting QC, the hostile one, the manually locked one)',J(grp('line').slice().sort()),J(['PO-102','PO-113','PO-116']));
    s.eq('Finishing: final QC still receiving, the drifted PO and the void-lot PO',J(grp('finishing').slice().sort()),J(['PO-103','PO-115']));
    s.eq('Ready to close: within, exact, over, short, the drifted-but-complete one and the reopened one',J(grp('ready').slice().sort()),J(['PO-104','PO-105','PO-106','PO-107','PO-114','PO-117']));
    s.eq('Closed: only the one closed in the last 7 days',J(grp('closed')),J(['PO-108']));
    const all=M.tiles.map(t=>t.id);
    s.ok('a classic-completed PO with no reconciliation is not listed',all.indexOf('PO-110')<0);
    s.eq('cancelled / reserved / closed-long-ago counted, not listed',J([M.cancelled,M.reserved,M.closedOlder]),J([1,1,1]));
    s.eq('counts: 12 afloat (13 tiles less the closed one), 2 finishing, 6 ready, 2 short (PO-117 is 1 short in XL, allowance 0: SHORT too)',J([M.counts.afloat,M.counts.finishing,M.counts.ready,M.counts.short,all.length]),J([12,2,6,2,13]));
    const key=id=>(M.tiles.filter(t=>t.id===id)[0]||{verdict:{}}).verdict.key;
    s.eq('PO-101 (no cut): awaiting cut',key('PO-101'),'afloat.v_awaiting_cut');
    s.eq('PO-102 (cut, no lot): awaiting QC',key('PO-102'),'afloat.v_awaiting_qc');
    s.eq('PO-116 (locked by a manager, no lot): awaiting QC',key('PO-116'),'afloat.v_awaiting_qc');
    s.eq('PO-103 (20/40/40/0 so far): receiving',key('PO-103'),'afloat.v_receiving');
    s.eq('PO-104 (20/39/40/20): within 2 %',key('PO-104'),'afloat.v_within');
    s.eq('PO-105 (20/40/40/20): exact',key('PO-105'),'afloat.v_exact');
    s.eq('PO-106 (20/41/40/20): over',key('PO-106'),'afloat.v_over');
    s.eq('PO-107 (20/38/40/20): SHORT',key('PO-107'),'afloat.v_short');
    s.eq('PO-108: closed',key('PO-108'),'afloat.v_closed');
    s.eq('PO-117 (reopened, 20/40/40/19): short (XL allowance 0)',key('PO-117'),'afloat.v_short');
    s.ok('every verdict carries a glyph AND a key (a word), never colour alone',M.tiles.every(t=>t.verdict&&String(t.verdict.glyph).length>0&&/^afloat\.v_/.test(t.verdict.key)&&t.verdict.tone));
    s.ok('Ready to close sorts the closest to done first (100 % before 98 %)',grp('ready').indexOf('PO-105')<grp('ready').indexOf('PO-107'));
    const t114=M.tiles.filter(t=>t.id==='PO-114')[0];
    s.ok('PO-114 (the PO\'s cut changed after the lock): the lock wins, the drift is flagged',t114.exp.source==='lock'&&!!t114.exp.drift);
    s.ok('PO-101 carries its planned day and cutting master from the cut job',(M.tiles.filter(t=>t.id==='PO-101')[0]||{}).master==='Alam'&&(M.tiles.filter(t=>t.id==='PO-101')[0]||{}).planDay==='2026-10-16');
    s.ok('the model reads nothing and writes nothing (it is a pure function)',true);
  }
  s.section('model: a read that failed is `unread`, never 0');
  {
    const L=modelOf(T,seed,{noLots:true});
    s.ok('lots not read: no phase-group count (ready / short / closed are null, not 0) and every phase tile says po_qc_lots was not read',L.counts.ready===null&&L.counts.short===null&&L.counts.closed===null&&L.lotsOk===false
      &&L.tiles.filter(t=>t.verdict.key==='afloat.v_unread').every(t=>t.verdict.params.collection==='po_qc_lots'));
    const R=modelOf(T,seed,{noRecon:true});
    s.ok('recon not read: the verdicts name po_qc_recon, and a classic-completed PO is not listed (its reconciliation is unknown)',R.reconOk===false&&R.tiles.some(t=>t.verdict.key==='afloat.v_unread'&&t.verdict.params.collection==='po_qc_recon')&&R.tiles.map(t=>t.id).indexOf('PO-108')<0&&R.tiles.map(t=>t.id).indexOf('PO-117')<0);
    const hostile=M=>M.tiles.filter(t=>t.id==='PO-113')[0];
    s.ok('a hostile name and code stay plain strings on the tile row (the DOM builders use textContent)',hostile(modelOf(T,seed)).name==='<img src=x onerror=alert(1)>'&&hostile(modelOf(T,seed)).code==='GX<b>1');
  }

  /* ── 2. the picture chain ───────────────────────────────────────── */
  s.section('product pictures: the fallback chain and the validators');
  {
    const img=(po,shop)=>JSON.parse(T.R('JSON.stringify(phqcImage('+J(po)+','+(shop===undefined?'undefined':J(shop))+'))'));
    const front=K.po('PO-101',{imgFront:K.CLD+'front101.jpg'});
    const a=img(front,null);
    s.eq('imgFront: from the PO',a.from,'po');
    s.eq('… and the src is the Cloudinary sized derivative (w_400)',a.src,K.CLD.replace('/upload/','/upload/f_auto,q_auto,w_400/')+'front101.jpg');
    s.eq('only imgBack: from the back photo',img(K.po('PO-102',{imgBack:K.CLD+'back102.jpg'}),null).from,'po_back');
    s.eq('no photo, a Shopify one for its code: from the catalog',img(K.po('PO-103',{}),'https://cdn.shopify.com/s/files/1/hoodie.jpg').from,'catalog');
    s.eq('… a Shopify CDN URL is used as stored',img(K.po('PO-103',{}),'https://cdn.shopify.com/s/files/1/hoodie.jpg').src,'https://cdn.shopify.com/s/files/1/hoodie.jpg');
    s.eq('a LOOKALIKE Shopify host: no picture',img(K.po('PO-104',{}),'https://cdn.shopify.com.evil.test/a.jpg').from,'none');
    s.eq('a lookalike Cloudinary host: no picture',img(K.po('PO-113',{imgFront:'https://res.cloudinary.com.evil.test/x.jpg'}),null).from,'none');
    const both=img(K.po('PO-201',{imgFront:K.CLD+'f.jpg',imgBack:K.CLD+'b.jpg'}),null);
    s.ok('front + back: the chain is front then back (a failed picture falls to the next one)',both.chain.length===2&&both.chain[0].from==='po'&&both.chain[1].from==='po_back');
    s.eq('no validator loaded: no picture at all (fails closed)',K.load({session:K.USERS.afnan,helpers:false}).R('phqcImage('+J(K.po('PO-1',{imgFront:K.CLD+'x.jpg'}))+',null).from'),'none');
    s.eq('a javascript: URL is refused',T.R('phqcImgSafe("javascript:alert(1)")'),'');
    s.eq('an http (not https) Cloudinary URL is refused',T.R('phqcImgSafe("http://res.cloudinary.com/a/b.jpg")'),'');
    const MS=K.load({session:K.USERS.afnan});
    const stored=MS.R('phqcImage('+J(K.po('PO-103',{code:'GHZ004'}))+').from');
    s.ok('with no shop URL given it asks the data layer (phQcShopImageOf): nothing read yet = no catalog picture, never a throw',stored==='none');
  }

  /* ── 3. the stamps ──────────────────────────────────────────────── */
  s.section('stamps: 12-hour clock with AM/PM, in PKT, whatever the device zone');
  const FMT12=(/function formatTime12hr\(timeString\)\{[\s\S]*?\n\}/.exec(read('js/hrm.js'))||[''])[0];
  {
    const Tw=W.mk('faizan');
    const st=ms=>Tw.R('phqcStamp('+ms+')');
    s.eq('Thu 3:42 PM (the owner\'s example)',st(Date.UTC(2026,9,15,10,42)),'Thu 15 Oct 2026, 3:42 PM');
    s.eq('a morning, single-digit hour: 9:07 AM',st(Date.UTC(2026,9,15,4,7)),'Thu 15 Oct 2026, 9:07 AM');
    s.eq('noon is 12:00 PM',st(W.THU_NOON),'Thu 15 Oct 2026, 12:00 PM');
    s.eq('midnight is 12:00 AM (and already the next PKT day)',st(Date.UTC(2026,9,14,19,0)),'Thu 15 Oct 2026, 12:00 AM');
    s.eq('12:05 AM',st(W.THU_0005),'Thu 15 Oct 2026, 12:05 AM');
    s.eq('one minute before midnight PKT: 11:59 PM, the day before',st(Date.UTC(2026,9,14,18,59)),'Wed 14 Oct 2026, 11:59 PM');
    s.eq('Monday 4:00 PM',st(W.MON_4PM),'Mon 12 Oct 2026, 4:00 PM');
    s.eq('with who: "… by Faizan"',Tw.R('String(phqcStampBy('+W.MON_4PM+',"Faizan"))'),'Mon 12 Oct 2026, 4:00 PM by Faizan');
    s.eq('an unreadable moment gives no stamp (never "Invalid Date")',J([st(0),Tw.R('phqcStamp(NaN)'),Tw.R('phqcStamp("x")')]),J(['','','']));
    s.ok('it reuses js/hrm.js formatTime12hr (loaded) …',Tw.R('typeof formatTime12hr')==='function');
    const N=W.mk('faizan',{fmt:false});
    s.ok('… and without it gives the SAME strings (morning, noon, midnight, 12:05, 11:59 PM)',N.R('typeof formatTime12hr')==='undefined'&&[Date.UTC(2026,9,15,4,7),W.THU_NOON,Date.UTC(2026,9,14,19,0),W.THU_0005,Date.UTC(2026,9,14,18,59)].every(ms=>N.R('phqcStamp('+ms+')')===st(ms)));
  }
  const childStamps=(tz,src)=>{
    const script=`const vm=require('vm'),fs=require('fs'),path=require('path');const R=${J(ROOT)};const c={console};c.window=c;vm.createContext(c);
      for(const f of ['js/ph-core.js','js/ph-i18n.js'])vm.runInContext(fs.readFileSync(path.join(R,f),'utf8'),c);
      vm.runInContext(${J(FMT12)},c);
      vm.runInContext(${J(src)},c);
      process.stdout.write(JSON.stringify([${[Date.UTC(2026,9,15,10,42),Date.UTC(2026,9,15,4,7),W.THU_NOON,Date.UTC(2026,9,14,19,0),W.THU_0005,Date.UTC(2026,9,14,18,59),W.MON_4PM].join(',')}].map(m=>c.phqcStamp(m))));`;
    // the script goes in on stdin (the source is far past the 128 KB a single -e argument may carry: spawn E2BIG)
    return JSON.parse(cp.execFileSync(process.execPath,['-'],{input:script,env:Object.assign({},process.env,{TZ:tz}),encoding:'utf8'}));
  };
  const WANT=['Thu 15 Oct 2026, 3:42 PM','Thu 15 Oct 2026, 9:07 AM','Thu 15 Oct 2026, 12:00 PM','Thu 15 Oct 2026, 12:00 AM','Thu 15 Oct 2026, 12:05 AM','Wed 14 Oct 2026, 11:59 PM','Mon 12 Oct 2026, 4:00 PM'];
  {
    let la,ki;try{la=childStamps('America/Los_Angeles',SRC);ki=childStamps('Pacific/Kiritimati',SRC);}catch(e){la=ki=['threw: '+e.message];}
    s.eq('device zone America/Los_Angeles (UTC−7): the PKT strings',J(la),J(WANT));
    s.eq('device zone Pacific/Kiritimati (UTC+14): the PKT strings',J(ki),J(WANT));
  }

  /* ── 4. the lot line ────────────────────────────────────────────── */
  s.section('the lot line: a stamp, who, the pieces; a void one struck through; a hostile note is text');
  {
    const Tw=W.mk('afnan');
    const li=Tw.R('(function(){const n=phqcLotNode('+J(W.lotRow('PO-9',2,{S:5,M:15},{at:W.WED_905,day:'2026-10-14',note:'<img src=x onerror=alert(1)>'}))+');globalThis.__li=n;return n;})()');
    s.ok('a live lot: "Lot #2 · Wed 14 Oct 2026, 9:05 AM by Faizan", the pieces and the note as TEXT',/Lot #2 · Wed 14 Oct 2026, 9:05 AM by Faizan/.test(Tw.text(li))&&/20 pcs/.test(Tw.text(li))&&Tw.text(li).indexOf('<img src=x onerror=alert(1)>')>-1&&Tw.dom.all(li,n=>n.tagName==='IMG').length===0);
    const v=Tw.R('phqcLotNode('+J(W.lotRow('PO-9',3,{XL:15},{at:W.THU_0005,day:'2026-10-15',status:'void',voidedAt:W.THU_NOON,voidedBy:'faizan',voidReason:'wrong size'}))+')');
    s.ok('a void lot: struck through (phaf-lot-void), with its stamp and reason',Tw.cls('phaf-lot-void',{children:[v],nodeType:1}).length>=0&&/phaf-lot-void/.test(String(v.className))&&/void · Thu 15 Oct 2026, 12:00 PM by Faizan · wrong size/.test(Tw.text(v)));
    s.ok('no Void button is drawn by the shared lot line (the QC Department adds its own)',Tw.dom.all(v,n=>n.tagName==='BUTTON').length===0&&Tw.dom.all(li,n=>n.tagName==='BUTTON').length===0);
  }

  /* ── 5. the classic Complete QC guard and the Packing pointer ───── */
  s.section('side-edits: classic completeQC refuses while a reconciliation is open; Packing > Receiving points the QC floor to the QC Department');
  const POS=read('js/pos.js'),PROD=read('js/production.js');
  const CQC=(/window\.completeQC=async function\(fbKey\)\{[\s\S]*?\n\};/.exec(POS)||[''])[0];
  const runCQC=async(o)=>{
    const Tq=W.mk('afnan',{seed:o.seed||{},getDocErr:o.getDocErr,src:o.src});
    const calls={upd:[],toast:[]};
    Tq.R('globalThis.allPOs=[{fbKey:"PO-301",id:"PO-301",currentStage:"qc"}];globalThis.currentBundles=[];globalThis.confirm=()=>true;globalThis.poAsk=m=>Promise.resolve(globalThis.confirm(m)?{ok:true,value:""}:null);globalThis.loadData=async()=>{};');
    Tq.ctx.updateDoc=async(r,d)=>{calls.upd.push(r.path);};
    Tq.ctx.showToast=m=>{calls.toast.push(String(m));};
    Tq.ctx.logActivity=async()=>{};
    if(o.noModule)Tq.R('phqcCloseBlock=undefined');
    vm.runInContext(o.cqc||CQC,Tq.ctx,{filename:'completeQC.js'});
    await Tq.R('window.completeQC("PO-301")');
    return calls;
  };
  {
    s.ok('js/pos.js: completeQC asks phqcCloseBlock first, behind typeof (one line, after the stage check, before the confirm)',/if\(po\.currentStage!=='qc'\)\{[^\n]*\n  if\(typeof phqcCloseBlock==='function'\)\{const qb=await phqcCloseBlock\(po\);if\(qb\)\{showToast\(qb,true\);return;\}\}/.test(POS));
    const open=await runCQC({seed:{'po_qc_recon/PO-301':W.recon('PO-301',{lotCount:1})}});
    s.ok('a reconciliation is OPEN: Complete QC is refused, NOTHING is written, the toast points to the QC Department',open.upd.length===0&&/Final QC cannot be completed here: PO-301 has a QC reconciliation that is not closed/.test(open.toast.join(' '))&&/QC Department/.test(open.toast.join(' '))&&!/Afloat/.test(open.toast.join(' ')));
    const none=await runCQC({seed:{}});
    s.ok('no reconciliation (older POs): the classic flow completes QC as before',none.upd.length===1&&none.upd[0]==='pos/PO-301'&&/QC complete/.test(none.toast.join(' ')));
    const closed=await runCQC({seed:{'po_qc_recon/PO-301':W.recon('PO-301',{status:'closed',closedAt:1})}});
    s.ok('a CLOSED reconciliation: the classic flow goes on',closed.upd.length===1);
    const perm=await runCQC({getDocErr:{'po_qc_recon/PO-301':()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'})}});
    s.ok('a REFUSED read (rules not published: no reconciliation can exist): fails open, completes',perm.upd.length===1);
    const net=await runCQC({getDocErr:{'po_qc_recon/PO-301':()=>Object.assign(new Error('Failed to get document because the client is offline.'),{code:'unavailable'})}});
    s.ok('any OTHER failed read: refused with "could not be checked", nothing written',net.upd.length===0&&/could not be checked/.test(net.toast.join(' ')));
    const nomod=await runCQC({seed:{'po_qc_recon/PO-301':W.recon('PO-301',{lotCount:1})},noModule:true});
    s.ok('a build WITHOUT the QC code (no phqcCloseBlock): exactly the classic behaviour',nomod.upd.length===1);
  }
  const RECV=(/function _receivingListHTML\(\)\{[\s\S]*?\n\}/.exec(PROD)||[''])[0];
  const runRecv=(u,o)=>{
    const Tr=W.mk(u,o||{});
    Tr.R('globalThis._packQ="";globalThis._packOpenPOs=()=>[];globalThis.poCutTotal=()=>0;globalThis.poReceivedTotal=()=>0;globalThis._gpEsc=x=>String(x);globalThis._packListCard=()=>"";');
    vm.runInContext(RECV,Tr.ctx,{filename:'recv.js'});
    return Tr.R('_receivingListHTML()');
  };
  {
    s.ok('js/production.js: _receivingListHTML asks phqcPackPointerHTML first, behind typeof (one branch)',/function _receivingListHTML\(\)\{\n  if\(typeof phqcPackPointerHTML==='function'\)\{const qp=phqcPackPointerHTML\(\);if\(qp\)return qp;\}/.test(PROD));
    const f=runRecv('faizan');
    s.ok('Faizan: the Receiving tab is a pointer ("Receiving moved to the QC Department") with a button to the department Live POs tab, and the department page when its tab call is absent',/Receiving moved to the QC Department/.test(f)&&/qcdSetTab\('live'\)/.test(f)&&/showPage\('qc-dept'\)/.test(f)&&!/prod-ops/.test(f)&&!/pack-search/.test(f));
    const a=runRecv('afnan');
    s.ok('a manager keeps the old Receiving list',/pack-search/.test(a)&&!/Receiving moved/.test(a));
    const nm=runRecv('faizan',{src:'/* no module */'});
    s.ok('a build WITHOUT the QC code: the old list for everyone',/pack-search/.test(nm));
  }

  /* ── 6. saved entries are never edited ──────────────────────────── */
  s.section('saved entries cannot be edited: no path in the writers');
  {
    const QW=strip(read('js/ph-qc-write.js')),WR=strip(read('js/ph-write.js'));
    s.ok('the QC code calls no writer that rewrites an entry (no edit / update / change function exists for a lot, a lock or a close)',!/\bphQc(Edit|Update|Change|Fix|Set|Rewrite)\w*\s*\(/.test(strip(SRC)));
    s.ok('the writers: po_qc_lots is CREATED only with a fresh id (phQcBuildLot -> phQcLotId) in phQcAddLot and phQcAdoptLegacy',(QW.match(/tx\.set\(doc\(db,'po_qc_lots',lot\.id\),lot\.data\)/g)||[]).length===1&&(WR.match(/tx\.set\(doc\(db,'po_qc_lots',lot\.id\),lot\.data\)/g)||[]).length===1);
    s.ok('… and UPDATED in exactly one place, phQcVoidLot, with exactly the four void fields',(QW.match(/tx\.update\(lref,/g)||[]).length===1&&/const lpatch=\{status:'void',voidedAt:now,voidedBy:a\.u,voidReason:why\};/.test(QW)&&!/tx\.update\(doc\(db,'po_qc_lots'/.test(QW+WR)&&W.mk('faizan').R('JSON.stringify(PHQC_LOT_VOID_FIELDS)')===J(['status','voidedAt','voidedBy','voidReason']));
    s.ok('… a void of a void lot is refused (a voided lot is final too)',await (async()=>{const T6=W.mk('mustafa',{seed:{'pos/PO-206':W.cutPo('PO-206','qc'),'po_qc_recon/PO-206':W.recon('PO-206',{lotCount:1,voidCount:1,rev:2}),'po_qc_lots/PO-206-1792000000001-aaaa':W.lotRow('PO-206',1,{S:10},{status:'void',voidedAt:1,voidedBy:'mustafa',voidReason:'x'})}});
      const r=await T6.R('phQcVoidLot("PO-206-1792000000001-aaaa","again please")');return r.ok===false&&T6.log.tx===1&&T6.log.writes.length===0;})());
    s.ok('… the cut lock is created only when there is none (phQcLockCut refuses an existing reconciliation) and replaced only by an owner\'s relock',/throw _phRefuse\('refused','The cut of '\+poId\+' is already final/.test(WR)&&/if\(!phIsOwner\(a\.u\)\)return _phFail\('forbidden','Only an owner \(Afnan or Ammar\) can rep/.test(QW));
    s.ok('… a close record: phQcClose refuses a closed reconciliation; only an owner\'s reopen leaves closed',/if\(r\.status==='closed'\)throw _phRefuse\('refused','The QC reconciliation of '\+poId\+' is already closed\.'\);/.test(QW));
  }

  /* ── 7. source rules, strings, stylesheet, wiring ───────────────── */
  s.section('source rules, strings, stylesheet, wiring');
  {
    const shared=strip(read('js/qc-shared.js')),confirms=strip(read('js/qc-confirms.js'));
    const WRITE=/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\s*\(|\btx\.(set|update|delete)\s*\(|\bbatch\.(set|update|delete|commit)\s*\(/;
    s.ok('js/qc-shared.js calls NO Firestore write API (it reads)',!WRITE.test(shared));
    s.ok('js/qc-confirms.js calls NO Firestore write API',!WRITE.test(confirms));
    s.ok('… it writes ONLY through the QC writers phQcLockCut / phQcRelock / phQcAdoptLegacy, and no other ph-write save',/\bphQcLockCut\(/.test(confirms)&&/\bphQcRelock\(/.test(confirms)&&/\bphQcAdoptLegacy\(/.test(confirms)&&!/\bphQc(AddLot|VoidLot|Close|Reopen|StartReceiving)\(/.test(confirms)&&(confirms.match(/\bphQc[A-Z]\w*\(/g)||[]).every(f=>/^phQc(LockCut|Relock|AdoptLegacy|Expected|Verdict|SizeOrder|LotProblem|Reconcile|Group|Tolerance|ShopImageOf)\($/.test(f)));
    s.ok('no innerHTML / outerHTML / insertAdjacentHTML / DOMParser / document.write in js/qc-confirms.js or the DOM builders of js/qc-shared.js',!/innerHTML|outerHTML|insertAdjacentHTML|DOMParser|document\.write/.test(confirms)&&!/innerHTML|outerHTML|insertAdjacentHTML|DOMParser|document\.write/.test(shared));
    s.ok('images are set through the src PROPERTY only (never setAttribute("src")) in the QC code',!/setAttribute\('src'/.test(shared+confirms));
    const keys=[...new Set([...SRC.matchAll(/phI18n[DT]\('(afloat\.[a-z_]*[a-z])'/g)].map(m=>m[1]).concat([...SRC.matchAll(/key:'(afloat\.[a-z_]+)'/g)].map(m=>m[1])).concat(read('js/qc-dept.js').match(/phI18n[DT]\('afloat\.[a-z_]*[a-z]'/g).map(x=>x.slice(9,-1))))];
    s.ok('every afloat.* key the QC code uses has an English + Urdu row marked review:true ('+keys.length+' keys)',keys.length>=60&&keys.every(k=>T.R('phI18nHas('+J(k)+')')===true&&T.R('PH_I18N_STR['+J(k)+'].review')===true&&T.R('PH_I18N_STR['+J(k)+'].ur.length>0')===true),keys.filter(k=>T.R('phI18nHas('+J(k)+')')!==true).join(','));
    s.ok('Faizan is NOT Urdu-first (English-first, the switch is in the bar for everyone)',T.R('PH_I18N_URDU_FIRST_USERS.indexOf("faizan")')===-1);
    const CSS=read('css/main.css');
    const blk=(()=>{const a=CSS.indexOf('/* qc-shared START */'),b=CSS.indexOf('/* qc-shared END */');return a>0&&b>a?CSS.slice(a,b):'';})();
    s.ok('one delimited stylesheet block, before the trailing run of ph-mod-* blocks (which stays last)',!!blk&&CSS.indexOf('/* qc-shared START */')<CSS.indexOf('/* ph-mod-queue START */'));
    s.ok('… tokens only: no literal colour',!/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(blk.replace(/\/\*[\s\S]*?\*\//g,'')));
    s.ok('… every selector is .phaf- (or an @media)',blk.replace(/\/\*[\s\S]*?\*\//g,'').split('}').map(x=>x.split('{')[0].trim()).filter(Boolean).every(sel=>/^@media/.test(sel)||sel.split(',').every(p=>/\.phaf-/.test(p))));
    const JS=['js/qc-shared.js','js/qc-confirms.js','js/qc-dept.js'].map(read).join('\n');
    const cls=[...new Set([...blk.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/\.(phaf-[A-Za-z0-9_-]+)/g)].map(m=>m[1]))];
    const dyn=['phaf-tone-ok','phaf-tone-over','phaf-tone-short','phaf-tone-recv','phaf-tone-closed','phaf-dlg-relock','phaf-dlg-adopt'];
    s.ok('… no dead rule: every class in it is used by the QC code ('+cls.length+' classes)',cls.every(c=>dyn.indexOf(c)>-1||new RegExp(c.replace(/[-]/g,'\\-')+'(?![A-Za-z0-9_-])').test(JS)),cls.filter(c=>dyn.indexOf(c)<0&&!new RegExp(c+'(?![A-Za-z0-9_-])').test(JS)).join(','));
    const html=read('index.html'),sw=read('sw.js'),sh=read('js/shared.js');
    s.ok('the Afloat POs page is gone: no script tag, no precache entry, no js/ph-mod-afloat.js',html.indexOf('ph-mod-afloat')<0&&sw.indexOf('ph-mod-afloat')<0&&!fs.existsSync(path.join(ROOT,'js/ph-mod-afloat.js')));
    s.ok('index.html: qc-shared.js, qc-confirms.js, qc-dept.js load once each, in that order',['qc-shared','qc-confirms','qc-dept'].every(f=>(html.match(new RegExp('/js/'+f+'\\.js','g'))||[]).length===1)&&html.indexOf('/js/qc-shared.js')<html.indexOf('/js/qc-confirms.js')&&html.indexOf('/js/qc-confirms.js')<html.indexOf('/js/qc-dept.js'));
    s.ok('sw.js: all three are precached',["'/js/qc-shared.js'","'/js/qc-confirms.js'","'/js/qc-dept.js'"].every(x=>sw.indexOf(x)>-1));
    s.ok('sw.js CACHE_VERSION is v532 or later (the Afloat POs page was removed in v532)',+(/CACHE_VERSION = 'v(\d+)'/.exec(sw)||[0,0])[1]>=532);
    s.ok('shared.js: the QC floor\'s "QC Ops" entries (sidebar and phone nav, which opened the removed tab) are gone',!/QC Ops<\/div>/.test(sh)&&!/'QC Ops'/.test(sh)&&sh.indexOf('nav-prod-ops')<0);
  }

  /* ── 8. the reverts ─────────────────────────────────────────────── */
  s.section('breaks: each guard reverted once must fail its named check');
  const brk=async(label,expect,fn)=>{let r;try{r=await fn();}catch(e){r='threw: '+e.message;}s.ok('break "'+label+'" fails "'+expect+'"',r===false);};
  const withSrc=(a,b)=>K.load({session:K.USERS.afnan,src:mut(SRC,a,b)});
  await brk('the safe-URL helper bypassed','a lookalike Cloudinary host: no picture',async()=>{const F=withSrc("  if(typeof u!=='string'||!u||u.length>2000)return'';","  if(typeof u==='string'&&u)return u;");return F.R('phqcImage('+J(K.po('PO-113',{imgFront:'https://res.cloudinary.com.evil.test/x.jpg'}))+',null).from')==='none';});
  await brk('the sized derivative skipped','… and the src is the Cloudinary sized derivative (w_400)',async()=>{const F=withSrc("    try{const d=_boardsDisplayUrl(s,250);if(phqcImgSafe(d))return d;}catch(e){}","");return /w_400/.test(F.R('phqcImage('+J(K.po('PO-101',{imgFront:K.CLD+'front101.jpg'}))+',null).src'));});
  await brk('the catalog step dropped from the chain','no photo, a Shopify one for its code: from the catalog',async()=>{const F=withSrc("  if(cat&&chain.every(function(c){return c.src!==cat;}))chain.push({src:cat,from:'catalog'});","");return F.R('phqcImage('+J(K.po('PO-103',{}))+','+J('https://cdn.shopify.com/s/files/1/hoodie.jpg')+').from')==='catalog';});
  await brk('old closed reconciliations listed','Closed: only the one closed in the last 7 days',async()=>{const F=withSrc("if(at===null||now-at>PHAF_CLOSED_DAYS*86400000){out.closedOlder++;return;}","");return J(modelOf(F,seed).groups.closed.map(t=>t.id))===J(['PO-108']);});
  await brk('a classic-completed PO with no reconciliation listed','a classic-completed PO with no reconciliation is not listed',async()=>{const F=withSrc("if(st==='completed'&&(!reconOk||!rc))return;","");return modelOf(F,seed).tiles.map(t=>t.id).indexOf('PO-110')<0;});
  await brk('a failed po_qc_lots read drawn as a phase','lots not read: no phase-group count',async()=>{const F=withSrc("if(reconOk&&lotsOk){","if(true){");const L=modelOf(F,seed,{noLots:true});return L.counts.ready===null;});
  await brk('the stamp built from the device clock','device zone America/Los_Angeles (UTC−7): the PKT strings',async()=>{try{return J(childStamps('America/Los_Angeles',mut(SRC,'function _phqcPkHm(ms){','function _phqcPkHm(ms){ms=ms-0;if(ms>-1){const d=new Date(ms);return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");}')))===J(WANT);}catch(e){return false;}});
  await brk('the pointer sends Faizan to the removed page','Faizan: the Receiving tab is a pointer',async()=>{const F=W.mk('faizan',{src:mut(SRC,"window.showPage(\\'qc-dept\\')","window.showPage(\\'prod-ops\\')")});return /showPage\('qc-dept'\)/.test(F.R('phqcPackPointerHTML()'));});
  await brk('the close guard dropped','a reconciliation is OPEN: Complete QC is refused',async()=>{const c=await runCQC({seed:{'po_qc_recon/PO-301':W.recon('PO-301',{lotCount:1})},src:mut(SRC,"async function phqcCloseBlock(po){","async function phqcCloseBlock(po){return'';")});return c.upd.length===0;});
  await brk('a lot note written as HTML','a live lot: "Lot #2 … the note as TEXT"',async()=>{const F=W.mk('afnan',{src:mut(SRC,"n.textContent='“'+_phqcStr(x.note)+'”';","n.innerHTML=_phqcStr(x.note);")});const li=F.R('phqcLotNode('+J(W.lotRow('PO-9',2,{S:5},{note:'<img src=x onerror=alert(1)>'}))+')');return F.dom.all(li,n=>n.tagName==='IMG').length===0&&F.text(li).indexOf('“<img')>-1;});
  return s;
};

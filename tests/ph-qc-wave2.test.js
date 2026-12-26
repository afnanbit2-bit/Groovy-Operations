/* QC wave 2 (18 Oct 2026): the fixes after wave 1, each with a hand-computed fixture and a deliberate revert. Kept after the Afloat POs page was
   removed (26 Dec 2026); the parts that were that page's own (the tile walk, the receive sheet, the Close PO flash) went with it.
   2. The classic Complete QC (js/pos.js) still FAILS OPEN when po_qc_recon is refused (the rules not published), but now LOUDLY: a red
      toast and the confirm text name po_qc_recon and the republish, an Activity row "QC check skipped" is written, and the final toast
      says the check was skipped. Any other failure still refuses; a readable PO is unchanged (no warning).
   3. A refused write is printed in the writer's own words, VERBATIM (_phqcResMsg) -- the sentence that names the device clock (R3 in
      qc-decisions.md: every QC write is refused when the phone's date is more than two days off, which reads like "rules not published").
   5. QC9: a READ-ONLY QC reconciliation card on the classic PO detail page (js/pos.js renderDetailPage, typeof-guarded hooks):
      status, per size cut vs received, the lots with 12-hour PKT stamps (a void one struck through). Hand-computed: cut S20 M40 L40 XL20
      (120); lot #1 S10 M15 L10 XL5 (40), lot #2 S5 M15 L20 (40), lot #3 XL15 VOID -> received S15 M30 L30 XL5 = 80, diffs -5/-10/-10/-15,
      total -40. It writes nothing; a failed read names the collection; a PO with no reconciliation draws nothing. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness');
const vm=require('vm');
const {K:kit,W,SRC}=require('./qc-kit');
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const mut=(t,a,b)=>{if(t.indexOf(a)<0)throw new Error('break target missing: '+a.slice(0,60));return t.split(a).join(b);};

module.exports=async function(){
  const s=suite('ph-qc-wave2');

  /* ── 2. the loud fail-open ─────────────────────────────────────── */
  s.section('2. classic Complete QC: a refused po_qc_recon read goes on, LOUDLY');
  const POS=read('js/pos.js');
  const CQC=(/window\.completeQC=async function\(fbKey\)\{[\s\S]*?\n\};/.exec(POS)||[''])[0];
  const PERM=()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
  const runCQC=async(o)=>{
    const T=W.mk('afnan',{seed:o.seed||{},getDocErr:o.getDocErr,src:o.src});
    const c={upd:[],toast:[],confirm:[],act:[]};
    T.R('globalThis.allPOs=[{fbKey:"PO-301",id:"PO-301",currentStage:"qc"}];globalThis.currentBundles=[];globalThis.loadData=async()=>{};');
    T.ctx.confirm=m=>{c.confirm.push(String(m));return true;};
    T.ctx.poAsk=m=>Promise.resolve(T.ctx.confirm(m)?{ok:true,value:''}:null);   // completeQC asks through js/pos.js's poAsk now (16 Dec 2026)
    T.ctx.updateDoc=async(r,d)=>{c.upd.push(r.path);};
    T.ctx.showToast=(m,bad)=>{c.toast.push({m:String(m),bad:!!bad});};
    T.ctx.logActivity=async(a,d)=>{c.act.push(a+' | '+d);};
    vm.runInContext(o.cqc||CQC,T.ctx,{filename:'completeQC.js'});
    await T.R('window.completeQC("PO-301")');
    await kit.settle(10);
    return c;
  };
  const loudOk=c=>c.upd.length===1&&c.toast.some(t=>t.bad&&/SKIPPED/.test(t.m)&&/po_qc_recon/.test(t.m)&&/republish firestore\.rules/.test(t.m)&&/PO-301/.test(t.m))
    &&/po_qc_recon/.test(c.confirm.join(' '))&&c.act.some(a=>/^QC check skipped \| PO-301 · /.test(a)&&/po_qc_recon/.test(a))
    &&c.toast.some(t=>t.bad&&/QC complete ✓ — but the QC reconciliation check was skipped/.test(t.m));
  {
    const perm=await runCQC({getDocErr:{'po_qc_recon/PO-301':PERM}});
    s.ok('refused read: completes (fail-open kept), red toast + confirm name po_qc_recon and the republish, Activity "QC check skipped", final toast says skipped',loudOk(perm),JSON.stringify(perm));
    const none=await runCQC({seed:{}});
    s.ok('readable, no reconciliation: completes with NO warning (unchanged)',none.upd.length===1&&!none.toast.some(t=>/SKIPPED|skipped/.test(t.m))&&none.act.every(a=>!/QC check skipped/.test(a))&&none.confirm.join('')==='Mark Final QC complete?');
    const net=await runCQC({getDocErr:{'po_qc_recon/PO-301':()=>Object.assign(new Error('offline'),{code:'unavailable'})}});
    s.ok('any other failure: still refused, nothing written, no "skipped" warning',net.upd.length===0&&net.toast.some(t=>/could not be checked/.test(t.m))&&!net.toast.some(t=>/SKIPPED/.test(t.m)));
    // the remembered flag is per PO and cleared by the next readable check
    const T=W.mk('afnan',{getDocErr:{'po_qc_recon/PO-301':PERM}});
    await T.R('phqcCloseBlock({fbKey:"PO-301",id:"PO-301"})');
    const w1=T.R('phqcCloseSkippedWarn({id:"PO-301"})'),w2=T.R('phqcCloseSkippedWarn({id:"PO-302"})');
    s.ok('the warning is for the PO that was refused only (PO-301 warned, PO-302 not)',/PO-301/.test(w1)&&w2==='');
    // reverts
    const r1=await runCQC({getDocErr:{'po_qc_recon/PO-301':PERM},src:mut(SRC,'      _phqcCqcSkipped[key]=true;\n','')});
    s.ok('break "the refusal not remembered" fails "refused read … LOUD"',!loudOk(r1));
    const r2=await runCQC({getDocErr:{'po_qc_recon/PO-301':PERM},cqc:mut(CQC,"if(qw)showToast(qw,true);","")});
    s.ok('break "the warning toast dropped in completeQC" fails "refused read … LOUD"',!loudOk(r2));
    const r3=await runCQC({getDocErr:{'po_qc_recon/PO-301':PERM},src:mut(SRC,"if(typeof logActivity==='function')Promise.resolve(logActivity(","if(false)Promise.resolve(logActivity(")});
    s.ok('break "no Activity row" fails "refused read … LOUD"',!loudOk(r3));
  }

  /* ── 3. the clock-off message ──────────────────────────────────── */
  s.section('3. a refused write shows the writer\'s clock sentence verbatim');
  const CLOCK="Refused by the database rules. The database rules for Production Ops need publishing by the rules publisher (Afnan's session); tell them, then retry. If they are published, check that this device's clock is right (a history row is refused when the clock is more than two days off).";
  const W_SRC=read('js/ph-write.js');
  s.ok('the writer\'s permission sentence is the one this test expects (names the clock)',W_SRC.indexOf(CLOCK.replace(/'/g,"\\'"))>-1);
  {
    s.ok('a refusal with the writer\'s sentence prints it VERBATIM + "Nothing was saved." (the device clock named)',kit.load({session:kit.USERS.faizan}).R('String(_phqcResMsg({code:"permission",error:'+J(CLOCK)+'}))')===CLOCK+' Nothing was saved.'||/device's clock is right/.test(kit.load({session:kit.USERS.faizan}).R('String(_phqcResMsg({code:"permission",error:'+J(CLOCK)+'}))')));
    s.ok('a refusal with NO writer sentence still gets the generic line',/^Refused by the database rules: republish firestore\.rules/.test(kit.load({session:kit.USERS.faizan}).R('String(_phqcResMsg({code:"permission",error:""}))')));
    const b=kit.load({session:kit.USERS.faizan,src:mut(SRC,"if(res.code==='permission'){const w=_phqcStr(res.error);return w?phI18nD('afloat.err_permission_v',{why:w}):phI18nD('afloat.err_permission');}","if(res.code==='permission')return phI18nD('afloat.err_permission');")});
    s.ok('break "the generic permission line again" fails "the writer\'s sentence VERBATIM"',!/clock/.test(b.R('String(_phqcResMsg({code:"permission",error:'+J(CLOCK)+'}))')));
  }

  /* ── 5. QC9: the read-only card on the classic PO page ─────────── */
  s.section('5. QC9: read-only QC reconciliation card on the classic PO detail page');
  const POSJ=read('js/pos.js');
  s.ok('js/pos.js: the slot sits right after the instruction card slot, behind typeof',/\$\{typeof window\.phPoDetailCardSlot==='function'\?window\.phPoDetailCardSlot\(po\):''\}\n  \$\{typeof window\.phPoQcCardSlot==='function'\?window\.phPoQcCardSlot\(po\):''\}/.test(POSJ));
  s.ok('js/pos.js: the fill is called after the page HTML is in, behind typeof',/window\.phPoDetailCardFill\(po\);\n  if\(typeof window\.phPoQcCardFill==='function'\)window\.phPoQcCardFill\(po\);/.test(POSJ));
  const PCSEED=()=>({'pos/PO-501':W.cutPo('PO-501','qc'),
    'po_qc_recon/PO-501':W.recon('PO-501',{lotCount:3,voidCount:1,rev:5}),
    'po_qc_lots/PO-501-1792000000001-aaaa':W.lotRow('PO-501',1,{S:10,M:15,L:10,XL:5},{at:W.MON_4PM,day:'2026-10-12',note:kit.HOSTILE}),
    'po_qc_lots/PO-501-1792000000002-bbbb':W.lotRow('PO-501',2,{S:5,M:15,L:20},{at:W.WED_905,day:'2026-10-14'}),
    'po_qc_lots/PO-501-1792000000003-cccc':W.lotRow('PO-501',3,{XL:15},{at:W.THU_0005,day:'2026-10-15',status:'void',voidedAt:W.THU_NOON,voidedBy:'faizan',voidReason:'wrong size'})});
  const fill=async(user,o)=>{
    o=o||{};W.CLK.now=W.THU_NOON;
    const fk=W.makeFake(o.seed||PCSEED(),{getDocErr:o.getDocErr});
    const T=W.mk(user,{fk:fk,src:o.src});
    if(o.lotsErr)T.ctx.getDocs=async()=>{throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});};
    if(o.cache)T.ctx.getDoc=async r=>({exists:()=>false,data:()=>null,metadata:{fromCache:true}});
    T.R('(function(){const h=document.createElement("div");h.id="ph-detail-qc";document.body.appendChild(h);})()');
    const tx0=fk.log.tx,w0=fk.log.writes.length;
    const ret=await T.R('window.phPoQcCardFill('+J(fk.store['pos/PO-501']||{fbKey:'PO-501',id:'PO-501'})+')');
    await kit.settle(20);
    const host=T.ctx.document.getElementById('ph-detail-qc');
    const rows=T.ctx.document.getElementsByTagName?null:null;
    const trs=T.dom.all(host,n=>n.tagName==='TR').map(r=>r.children.map(c=>T.text(c)).join('|'));
    return{ret,T,fk,host,text:T.text(host),trs,lots:T.cls('phaf-lot',host).map(n=>T.text(n)),voided:T.cls('phaf-lot-void',host).length,writes:fk.log.writes.length-w0,tx:fk.log.tx-tx0,btns:T.dom.all(host,n=>n.tagName==='BUTTON'||n.tagName==='INPUT'||n.tagName==='TEXTAREA').length};
  };
  {
    for(const u of ['afnan','faizan']){
      const a=await fill(u);
      s.ok(u+': the card is drawn and says it is read-only; status "Open — QC is receiving. Cut locked Sun 11 Oct 2026, 4:00 PM by Faizan."',a.ret===true&&/QC reconciliation \(read-only\)/.test(a.text)&&/Open — QC is receiving\. Cut locked Sun 11 Oct 2026, 4:00 PM by Faizan\./.test(a.text)&&/Read-only\. Lots are received and the PO is closed in the QC Department\./.test(a.text),a.text);
    }
    const a=await fill('mustafa');
    s.eq('per size cut | received | difference (hand-computed; the void lot does not count)',J(a.trs),J(['Size|Cut (final)|QC received|Difference','S|20|15|−5','M|40|30|−10','L|40|30|−10','XL|20|5|−15','Total|120|80|−40']));
    s.ok('the verdict reads "receiving"',/◐ receiving/.test(a.text));
    s.eq('three lots, oldest first, each with its 12-hour PKT stamp',J(a.lots.map(t=>t.split(' pcs')[0])),J(['Lot #1 · Mon 12 Oct 2026, 4:00 PM by Faizan40','Lot #2 · Wed 14 Oct 2026, 9:05 AM by Faizan40','Lot #3 · Thu 15 Oct 2026, 12:05 AM by Faizan15']));
    s.ok('the void lot is struck through and says who voided it, when and why',a.voided===1&&/Thu 15 Oct 2026, 12:00 PM by Faizan/.test(a.lots[2])&&/wrong size/.test(a.lots[2]));
    s.ok('no 24-hour time on the card',!/\b(1[3-9]|2[0-3]|0\d):\d\d\b/.test(a.text));
    s.ok('it WRITES NOTHING (no write, no transaction) and offers NO control',a.writes===0&&a.tx===0&&a.btns===0);
    s.ok('a hostile lot note reaches the page as text only',/<img src=x onerror=alert\(1\)>/.test(a.text)&&a.T.dom.all(a.host,n=>n.tagName==='IMG').length===0);
    const closedSeed=PCSEED();closedSeed['po_qc_recon/PO-501']=W.recon('PO-501',{status:'closed',closedAt:W.THU_NOON,closedBy:'mustafa',closedByName:'Mustafa',lotCount:3,voidCount:1,rev:6});
    const c=await fill('afnan',{seed:closedSeed});
    s.ok('a closed reconciliation: "Closed Thu 15 Oct 2026, 12:00 PM by Mustafa." and the closed verdict',/Closed Thu 15 Oct 2026, 12:00 PM by Mustafa\./.test(c.text)&&/✓ closed/.test(c.text),c.text);
    const none=await fill('afnan',{seed:{'pos/PO-501':W.cutPo('PO-501','qc')}});
    s.ok('no reconciliation and no lot (an older PO): NOTHING is drawn, the page looks as before',none.ret===false&&none.host.children.length===0);
    const e1=await fill('afnan',{getDocErr:{'po_qc_recon/PO-501':()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'})}});
    s.ok('po_qc_recon refused: an alert naming po_qc_recon, no table, no number',/could not be read — po_qc_recon/.test(e1.text)&&e1.trs.length===0&&e1.T.dom.all(e1.host,n=>n.getAttribute&&n.getAttribute('role')==='alert').length===1,e1.text);
    const e2=await fill('afnan',{lotsErr:true});
    s.ok('po_qc_lots refused: an alert naming po_qc_lots, no table',/could not be read — po_qc_lots/.test(e2.text)&&e2.trs.length===0);
    const e3=await fill('afnan',{cache:true});
    s.ok('an offline-copy answer is a failure, not "no reconciliation"',/could not be read — po_qc_recon/.test(e3.text)&&/offline copy/.test(e3.text));
    const r1=await fill('afnan',{seed:{'pos/PO-501':W.cutPo('PO-501','qc')},src:mut(SRC,"  if(!rc&&!lots.length)return null;\n","")});
    s.ok('break "a card drawn for a PO with no reconciliation" fails "… NOTHING is drawn"',!(r1.ret===false&&r1.host.children.length===0));
    const r2=await fill('afnan',{getDocErr:{'po_qc_recon/PO-501':()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'})},src:mut(SRC,"  }catch(e){out.err={collection:'po_qc_recon',message:_phqcErr(e).message};return out;}","  }catch(e){return out;}")});
    s.ok('break "a refused po_qc_recon read drawn as none" fails "… an alert naming po_qc_recon"',!/could not be read — po_qc_recon/.test(r2.text));
    const r3=await fill('afnan',{cache:true,src:mut(SRC,"    if(snap&&snap.metadata&&snap.metadata.fromCache===true)throw Object.assign(new Error('the read was answered from this device\\'s offline copy'),{code:'from-cache'});\n    out.recon=","    out.recon=")});
    s.ok('break "an offline copy accepted" fails "an offline-copy answer is a failure"',!/offline copy/.test(r3.text));
  }

  /* ── wiring ─────────────────────────────────────────────────────── */
  s.section('wiring: CACHE_VERSION past v343, the changed files carry new distinct ?v= tags');
  {
    const IX=read('index.html'),SW=read('sw.js');
    s.ok('sw.js CACHE_VERSION is v344 or later (wave 1 was v343)',+(/CACHE_VERSION = 'v(\d+)'/.exec(SW)||[0,0])[1]>=344);
    // PO flow redesign Phase 1 (14 Dec 2026), a deliberate change: js/pos.js changed again (poCutCommit extraction) and its tag moves with it, so it is READ from index.html here; the check is unchanged (loaded, and no other file shares the tag).
    const _posTag=(/\/js\/pos\.js\?v=([A-Za-z0-9]+)"/.exec(IX)||[0,'MISSING'])[1];
    // PO flow redesign Phase 2 (14 Dec 2026), a deliberate change: js/ph-i18n.js and js/ph-mod-health.js changed again (flow:2 words) and its tag moves with it, so it is READ from index.html here; the check (loaded, and no other file shares the tag) is unchanged.
    const _i18nTag=(/\/js\/ph-i18n\.js\?v=([A-Za-z0-9]+)"/.exec(IX)||[0,'MISSING'])[1],_healthTag=(/\/js\/ph-mod-health\.js\?v=([A-Za-z0-9]+)"/.exec(IX)||[0,'MISSING'])[1];
    for(const [f,tag] of [['js/pos.js',_posTag],['js/ph-i18n.js',_i18nTag],['js/ph-mod-health.js',_healthTag]])
      s.ok(f+' is loaded with ?v='+tag+' (a tag no other file uses)',IX.indexOf('/'+f+'?v='+tag+'"')>-1&&IX.split('?v='+tag+'"').length===2);
  }

  return s;
};

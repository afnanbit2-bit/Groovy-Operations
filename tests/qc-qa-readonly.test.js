/* QC QA read-only (23 Dec 2026): the QA harness (claude@groovy.op, session.qa) READS the whole QC Department and the QC data check and
   WRITES nothing. Also holds the Live POs truncation warning (recon 1500 / lots 3000) because it is the same screen.

   What this drives (the REAL files): qcdAccess / qcdCan / qcdcCan for every account, the Live POs page painted for the QA session (tabs, rows,
   no write button), the department's writers (start, receive, close, void, void entry, open dialog) and the classic writers in
   js/production.js (packRecord, bookTransfer, bstockAssign, bstockTransferCarton, qcRecord, qcResolveRework) refusing QA, and the banner
   a truncated recon / lots read draws. What it does NOT prove: the Firestore rules (QA writes are refused there by isQa(), see
   tests/rules-emulator-qa.js), a real browser. Each "break" mutates a source and requires its named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const LS={getItem:()=>null,setItem(){},removeItem(){}};
const {fixture,makeStore,NOW,recon,lot}=require('./qc-dept-fixture');
class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
const settle=async(pred,ms)=>{const t0=Date.now();while(Date.now()-t0<(ms||1500)){if(pred())return true;await new Promise(r=>setTimeout(r,10));}return pred();};
const QA={uid:'u-qa',u:'claude',name:'Claude (QA)',role:'owner',qa:true,email:'claude@groovy.op'};   // what auth.js builds for the QA login (role 'qa' becomes owner-styled + qa:true)
const FAIZAN={uid:'u4',u:'faizan',name:'Faizan',role:'packing',email:'faizan@groovy.op'};

function loadPage(user,opts){
  opts=opts||{};
  const st=makeStore(opts.fx||fixture());
  const toasts=[],calls={start:[]};
  const globals=Object.assign({},st.api,{
    Date:FixedDate,currentPage:'qc-dept',allPOs:[],localStorage:LS,history:{replaceState(){}},
    auth:{currentUser:{getIdToken:async()=>{}}},USER_DEFS:[{u:'faizan',name:'Faizan'},{u:'afnan',name:'Afnan'}],
    showToast:(m,e)=>{toasts.push({m:String(m),e:!!e});}
  },opts.globals||{});
  const a=harness.loadApp({files:['js/auth.js','js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],session:user,globals:globals});
  const ctx=a.ctx;
  if(typeof ctx.phI18nSetLang==='function')ctx.phI18nSetLang('en');
  const dom=domkit.install(ctx);
  ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(read('js/qc-shared.js'),ctx,{filename:'qc-shared.js'});
  vm.runInContext(read('js/qc-confirms.js'),ctx,{filename:'qc-confirms.js'});
  vm.runInContext(read('js/vendor-pass.js'),ctx,{filename:'vendor-pass.js'});
  vm.runInContext(opts.src||read('js/qc-dept.js'),ctx,{filename:'qc-dept.js'});
  ctx.window.showPage=function(id){ctx.currentPage=id;return Promise.resolve();};
  ctx.phQcStartReceiving=async function(id){calls.start.push(id);return{ok:true,id:id};};
  a.run('session='+J(user));
  return{a,ctx,dom,st,toasts,calls,
    R:c=>a.run(c),
    text:n=>n?n.textContent:'',
    byClass:c=>dom.byClass(dom.body,c),
    buttons:()=>dom.all(dom.body,n=>n.tagName==='BUTTON').map(n=>n.textContent),
    async render(){ctx.document.getElementById('main-content').textContent='';ctx.qcdRenderPage(ctx.document.getElementById('main-content'));}
  };
}
function loadClassic(user,mut){
  const toasts=[];
  const a=harness.loadApp({files:[],session:user,globals:{currentPage:'qc-dept',allPOs:[],localStorage:LS,showToast:(m,e)=>{toasts.push({m:String(m),e:!!e});}}});
  ['js/auth.js','js/ph-core.js','js/ph-data.js','js/qc-dept.js','js/production.js'].forEach(f=>{
    let src=read(f);
    ((mut||{})[f]||[]).forEach(([x,y])=>{if(src.indexOf(x)<0)throw new Error('break target missing in '+f+': '+x.slice(0,60));src=src.split(x).join(y);});
    vm.runInContext(src,a.ctx,{filename:f});
  });
  a.run('session='+J(user));
  return{a,toasts};
}

module.exports=async function(){
  const s=suite('qc-qa-readonly');

  s.section('access table: claude sees every tab and writes nothing; nobody else changed');
  {
    const b=harness.loadApp({files:['js/qc-dept.js','js/qc-datacheck.js'],globals:{currentPage:'dashboard'}});
    s.eq('claude: all five tabs, receive false, dispRecord false',b.run('JSON.stringify(qcdAccess("claude"))'),J({tabs:['live','barcode','bstock','disposition','older'],receive:false,dispRecord:false}));
    s.ok('claude sees the department and every tab',b.run('qcdCanSee("claude")')===true&&['live','barcode','bstock','disposition','older'].every(t=>b.run('qcdCan("tab:'+t+'","claude")')===true));
    s.ok('claude may NOT receive, record a disposition or do anything unknown',b.run('qcdCan("receive","claude")')===false&&b.run('qcdCan("disposition-record","claude")')===false&&b.run('qcdCan("void","claude")')===false);
    s.ok('claude reads the QC data check (it writes nothing)',b.run('qcdcCan("claude")')===true);
    s.ok('the data check is still not for Faizan, Haris, Arfat',['faizan','haris','arfat'].every(u=>b.run('qcdcCan("'+u+'")')===false));
    s.ok('the five real accounts are unchanged: full access',['afnan','ammar','mustafa','faizan','haris'].every(u=>b.run('JSON.stringify(qcdAccess("'+u+'"))')===b.run('JSON.stringify(qcdAccess("afnan"))')));
    s.ok('Arfat, Raees, a made-up name and "constructor" still get nothing',['arfat','raees','claudex','constructor',''].every(u=>b.run('qcdAccess('+J(u)+')')===null));
    const w=harness.loadApp({files:['js/ph-core.js','js/ph-data.js'],globals:{}});
    s.ok('the writers\' own lists (phCanQcOps, phCanManage, phIsOwner) hold claude out too',w.run('phCanQcOps("claude")')===false&&w.run('phCanManage("claude")')===false&&w.run('phIsOwner("claude")')===false);
  }

  s.section('the Live POs page as the QA session: everything visible, nothing to press');
  {
    const p=loadPage(QA);await p.render();
    const tabs=p.dom.all(p.dom.body,n=>n.tagName==='BUTTON'&&String(n.className).indexOf('qcd-tab')>-1).map(n=>n.getAttribute('data-qcd-tab'));
    s.eq('five tabs, in order',J(tabs),J(['live','barcode','bstock','disposition','older']));
    await settle(()=>p.byClass('qcd-row').length>0);
    s.eq('the seven rows are listed',p.byClass('qcd-row').length,7);
    const labels=p.buttons();
    s.ok('no Start receiving and no Close PO button on any row',!labels.some(t=>/Start receiving|Close PO|Receive|Reopen|Void/.test(t)));
    s.ok('the rows offer View / Open only',labels.filter(t=>/^(View|Open)$/.test(t)).length>=1);
    s.ok('it says View only',/View only/.test(p.text(p.ctx.document.getElementById('qcd-host'))));
    s.ok('every tab can be opened',['barcode','bstock','disposition','older','live'].every(t=>p.R('qcdSetTab("'+t+'")')===true));
    p.R('qcdSetTab("live")');
    // the detail of a PO ready to close: no receive, close or void control
    await p.R('qcdOpenPO("PO-366")');
    await settle(()=>/PO-366/.test(p.text(p.dom.body)));
    const dl=p.buttons();
    s.ok('PO detail: no Receive, Close, Void or Reopen button',!dl.some(t=>/Receive|Close|Void|Reopen/.test(t)));
    // writers refuse by themselves
    const calls=p.calls;
    const fakeBtn={type:'',addEventListener(){},disabled:false,textContent:''};
    s.eq('qcdStart: forbidden, the writer is never called',J((await p.R('qcdStart("PO-368")')).code),J('forbidden'));
    s.ok('...the writer was never reached',calls.start.length===0);
    s.eq('qcdReceiveSave: forbidden',(await p.R('qcdReceiveSave('+J(fakeBtn)+')')).code,'forbidden');
    s.eq('qcdCloseSave: forbidden',(await p.R('qcdCloseSave('+J(fakeBtn)+')')).code,'forbidden');
    s.eq('qcdVoidSave: forbidden',(await p.R('qcdVoidSave('+J(fakeBtn)+')')).code,'forbidden');
    s.eq('qcdVoidEntrySave: forbidden',(await p.R('qcdVoidEntrySave('+J(fakeBtn)+')')).code,'forbidden');
    s.ok('the receive sheet and the close / void dialogs do not open',p.R('qcdSheetOpen("329")')===false&&p.R('qcdDlgOpen({kind:"close"})')===false&&p.R('qcdDlgOpen({kind:"void",lotId:"x"})')===false);
    s.ok('NOTHING was written to the store',p.st.log.writes.length===0);
    // a real QC person still gets the buttons (the fence is the account, not the page)
    const f=loadPage(FAIZAN);await f.render();await settle(()=>f.byClass('qcd-row').length>0);
    s.ok('faizan on the same data still sees Start receiving and no View only note',f.buttons().some(t=>/Start receiving/.test(t))&&!/View only/.test(f.text(f.ctx.document.getElementById('qcd-host'))));
  }

  s.section('the classic QC writers and screens refuse QA (also hosted in the department)');
  {
    const c=loadClassic(QA);
    s.ok('_qcCanRecord() is false for QA, inside the department and on the standalone page',c.a.run('_qcCanRecord()')===false&&(c.a.run("currentPage='qc-disposition'"),c.a.run('_qcCanRecord()'))===false);
    c.a.run("currentPage='qc-dept'");
    for(const [fn,args] of [['packRecord','"x"'],['bookTransfer','"x"'],['bstockAssign','"x","M"'],['bstockTransferCarton','"x"'],['qcRecord','"x"'],['qcResolveRework','"x","barcode"']]){
      const n0=c.toasts.length;
      await c.a.run('window.'+fn+'('+args+')');
      s.ok(fn+': refused with a red "View only" toast and nothing else ('+J(c.toasts.slice(n0))+')',c.toasts.length===n0+1&&c.toasts[n0].e===true&&/View only/.test(c.toasts[n0].m));
    }
    // the same account WITHOUT qa:true (a real QC person) is not touched by the guard
    const r=loadClassic({uid:'u',u:'afnan',name:'Afnan',role:'owner'});
    const n0=r.toasts.length;await r.a.run('window.packRecord("missing")');
    s.ok('an owner gets past the QA guard (it fails later with "PO not found")',r.toasts.length===n0+1&&/PO not found/.test(r.toasts[n0].m));
    s.ok('_qcdQaView is true only for the QA session',c.a.run('_qcQaView()')===true&&r.a.run('_qcQaView()')===false);
  }

  s.section('Live POs: a truncated recon / lots read says so');
  {
    const mk=(nRecon,nLots)=>{
      const fx=fixture();
      for(let i=0;i<nRecon;i++)fx.recon.push(recon('PO-9'+String(i).padStart(4,'0')));
      for(let i=0;i<nLots;i++)fx.lots.push(lot('PO-9'+String(i%50).padStart(4,'0'),{M:1},{fbKey:'PO-9x-L'+i,at:NOW-1000-i}));
      return fx;
    };
    const run=async(nR,nL,user,src)=>{
      const fx=mk(nR,nL);
      const p=loadPage(user||FAIZAN,{fx,src});await p.render();
      await settle(()=>p.byClass('qcd-row').length>0,4000);
      return p;
    };
    const banners=p=>p.byClass('qcd-banner').map(n=>p.text(n));
    const small=await run(0,0);
    s.ok('well under the limits: no warning',banners(small).length===0);
    const base=fixture();
    const nR=1500-base.recon.length,nL=3000-base.lots.length;
    const edgeR=await run(nR-1,0);
    s.ok('1499 recon rows (one under the limit): no warning',!banners(edgeR).some(t=>/reconciliations/.test(t)));
    const rc=await run(nR,0);
    s.ok('1500 recon rows: a warning that names 1500 reconciliations',banners(rc).some(t=>/Only the newest 1500 QC reconciliations/.test(t))&&!banners(rc).some(t=>/QC lots/.test(t)));
    const lt=await run(0,nL);
    s.ok('3000 lots: a warning that names 3000 lots',banners(lt).some(t=>/Only the newest 3000 QC lots/.test(t))&&!banners(lt).some(t=>/reconciliations/.test(t)));
    const both=await run(nR,nL);
    s.eq('both: two warnings',banners(both).filter(t=>/Only the newest/.test(t)).length,2);
    s.ok('the rows are still listed under the warning',both.byClass('qcd-row').length===7);
    const qaT=await run(nR,0,QA);
    s.ok('QA sees the same warning',banners(qaT).some(t=>/Only the newest 1500/.test(t)));
    const brk=async(name,from,to,expectBanner)=>{
      const src=read('js/qc-dept.js');
      if(src.indexOf(from)<0)throw new Error('break target missing: '+from.slice(0,50));
      const p=await run(nR,nL,FAIZAN,src.split(from).join(to));
      s.ok('break "'+name+'" is caught',expectBanner(banners(p))===true);
    };
    await brk('truncated flag dropped from _qcdStage',',truncated:!!(st&&st.truncated)}',',truncated:false}',b=>b.filter(t=>/Only the newest/.test(t)).length<2);
    await brk('recon warning dropped','if(rc.ok&&rc.truncated)list.appendChild','if(false)list.appendChild',b=>!b.some(t=>/reconciliations/.test(t)));
    await brk('lots warning dropped','if(lt.ok&&lt.truncated)list.appendChild','if(false)list.appendChild',b=>!b.some(t=>/QC lots/.test(t)));
  }

  s.section('breaks: each guard reverted once, a named check must fail');
  {
    const ACC=src=>{const b=harness.loadApp({files:[],globals:{currentPage:'dashboard'}});vm.runInContext(src,b.ctx);return b;};
    const D=read('js/qc-dept.js');
    s.ok('break "claude given full rights" is caught',(()=>{const b=ACC(D.replace('claude:QCD_VIEW','claude:QCD_FULL'));return b.run('qcdCan("receive","claude")')===true;})());
    s.ok('break "claude dropped from the table" is caught',(()=>{const b=ACC(D.replace(',claude:QCD_VIEW',''));return b.run('qcdCanSee("claude")')===false;})());
    s.ok('break "QCD_VIEW may receive" is caught',(()=>{const b=ACC(D.replace('receive:false,dispRecord:false','receive:true,dispRecord:false'));return b.run('qcdCan("receive","claude")')===true;})());
    s.ok('break "data check closed to claude" is caught',(()=>{const b=ACC(read('js/qc-datacheck.js').replace(",'claude']","]"));return b.run('qcdcCan("claude")')===false;})());
    for(const [name,from,to,fn,args] of [
      ['packRecord guard dropped','window.packRecord=async function(fbKey){\n  if(_qcQaRefused())return;','window.packRecord=async function(fbKey){\n','packRecord','"x"'],
      ['bookTransfer guard dropped','window.bookTransfer=async function(fbKey){\n  if(_qcQaRefused())return;','window.bookTransfer=async function(fbKey){\n','bookTransfer','"x"'],
      ['bstockAssign guard dropped','window.bstockAssign=async function(fbKey,size,opts){\n  opts=opts||{};   // QC flow v1 (switch on): opts.pin = the PIN stamp of the person who boxes (qcv1GetPin); without the switch it is not read\n  if(_qcQaRefused())return;','window.bstockAssign=async function(fbKey,size,opts){\n  opts=opts||{};   // QC flow v1 (switch on): opts.pin = the PIN stamp of the person who boxes (qcv1GetPin); without the switch it is not read\n','bstockAssign','"x","M"'],
      ['bstockTransferCarton guard dropped','window.bstockTransferCarton=async function(cartonId){\n  if(_qcQaRefused())return;','window.bstockTransferCarton=async function(cartonId){\n','bstockTransferCarton','"x"'],
      ['_qcCanRecord ignores QA','function _qcCanRecord(){\n  if(_qcQaView())return false;','function _qcCanRecord(){\n','qcRecord','"x"']
    ]){
      const c=loadClassic(QA,{'js/production.js':[[from,to]]});
      const n0=c.toasts.length;
      try{await c.a.run('window.'+fn+'('+args+')');}catch(e){}
      const refused=c.toasts.length===n0+1&&/View only/.test(c.toasts[n0].m);
      s.ok('break "'+name+'" is caught',fn==='qcRecord'?(c.a.run("currentPage='qc-disposition'"),c.a.run('_qcCanRecord()')===true):!refused);
    }
  }
  return s;
};

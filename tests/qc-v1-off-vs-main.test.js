/* QC flow v1, switch OFF: the writers behave exactly as they did before the v1 commits, and no check has been swallowed by a comment.
   1. Comment scan: in the QC files no `//` or block comment holds code (a guard that fell onto the end of a comment line is switched off by it; this
      happened once on phQcClose: `...decided who` + `if(mv)throw ...` on ONE line, so the move check never ran). The scan strips comments with a small
      string-aware tokenizer and reports any comment that contains `if(` glued to a word, or `throw _ph`.
   2. The move check in phQcClose is live: a rules table that refuses `close` must stop a close (fails when the `if(mv)throw` is inside a comment).
   3. Differential: the same scenario runs on the code as it was BEFORE the v1 commits (git show of BASE, loaded into its own vm context) and on the
      working tree with the module loaded and the switch off; every answer and every resulting document must be equal.
      BASE = origin/main (7ae9298f, which CONTAINS PR 359's double-booking fix, unconditional: a3e112ac). Every file of the comparison is read from it, so the
      statement is: "with the switch off, every writer behaves exactly as on main". Without git history for it the differential part is skipped, loudly.
      The story covers the PR 359 cases (lost answer, Save again, double click, on a flow:2 and on a legacy PO) and (review 6) the packing and B-stock
      writers of old POs too: packRecord, bstockAssign (new carton and an open one), bstockTransferCarton, plus phQcVoidLot and the QC close. */
'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process');
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK,REPO}=require('./qc-m0-kit');
const J=JSON.stringify;
const BASE='7ae9298f19239cf9a742499e7752f9eadb3e2a40';   // origin/main with PR 359 (#359, "Fix a transfer or sort booked twice when the connection drops")
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js'];
const SCAN=['js/ph-qc-write.js','js/qc-v1-write.js','js/qc-flow.js','js/production.js','js/ph-write.js','js/qc-write.js','netlify/functions/qc-pin.js','netlify/lib/qc-pin-core.js'];

/* comments of a JS source -> [{text, line}] and the source with every comment blanked. Handles ' " ` strings and regex literals after ( , = : [ ! & | ? { } ; */
function comments(src){
  const out=[];let i=0,line=1,code='';const n=src.length;let last='';
  while(i<n){
    const c=src[i],d=src[i+1];
    if(c==='/'&&d==='/'){let j=i;while(j<n&&src[j]!=='\n')j++;out.push({text:src.slice(i,j),line});i=j;continue;}
    if(c==='/'&&d==='*'){let j=src.indexOf('*/',i+2);if(j<0)j=n;const t=src.slice(i,j+2);out.push({text:t,line});for(const ch of t){if(ch==='\n'){line++;code+='\n';}}i=j+2;continue;}
    if(c==='"'||c==="'"||c==='`'){let j=i+1;while(j<n&&src[j]!==c){if(src[j]==='\\')j++;if(src[j]==='\n')line++;j++;}code+=src.slice(i,j+1);i=j+1;last=c;continue;}
    if(c==='/'&&'(,=:[!&|?{};\n'.indexOf(last)>=0){let j=i+1,cls=false;while(j<n&&(src[j]!=='/'||cls)&&src[j]!=='\n'){if(src[j]==='\\')j++;else if(src[j]==='[')cls=true;else if(src[j]===']')cls=false;j++;}
      if(src[j]==='/'){code+=src.slice(i,j+1);i=j+1;last=')';continue;}}
    if(c==='\n')line++;
    code+=c;if(!/\s/.test(c))last=c;i++;
  }
  return{list:out,code};
}
const swallowed=list=>list.filter(c=>/[A-Za-z0-9_\])]if\s*\(|\bthrow\s+_ph|\bthrow\s+_qc/.test(c.text));
const baseSrc=(f,ref)=>{try{return cp.execFileSync('git',['show',(ref||BASE)+':'+f],{cwd:REPO,encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:1<<26});}catch(e){return null;}};

function norm(v){
  if(Array.isArray(v))return v.map(norm);
  if(v&&typeof v==='object'){const o={};Object.keys(v).sort().forEach(k=>{o[k]=norm(v[k]);});return o;}
  if(typeof v==='number'&&v>1e12)return '<ms>';
  if(typeof v==='string')return v.replace(/\d\d:\d\d PKT/g,'<hm>').replace(/\d{13}/g,'<T>').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g,'<iso>').replace(/-[a-z0-9]{4}(?=$|-)/g,'-<r>');
  return v;
}
const snapshot=S=>{const o={};['pos','po_qc_recon','po_qc_lots','po_qc_entries','hrm_notifications','counters','stock_transfers','bstock_items','bstock_cartons'].forEach(c=>S.colKeys(c).forEach(k=>{o[norm(k)]=norm(S.get(k));}));return o;};
const res=r=>({ok:!!r.ok,code:r.code,msg:norm(r.msg!==undefined?r.msg:r.error),already:!!r.already});

/* the same story on one side; `mk` builds a device (base or branch) */
async function story(mk){
  CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
  const S=makeStore();seed(S);const log=[];const add=(k,r)=>log.push([k,res(r)]);
  const f=mk(S,'faizan'),h=mk(S,'haris'),m=mk(S,'mustafa'),a=mk(S,'afnan'),q=mk(S,'shahmeer');
  for(const d of [f,h,m,a,q])await d.refresh();
  // PO-404 (cut 120): 110 received = short, outside the 2 % / 40-unit tolerance
  add('recv404',await f.receive('PO-404',{S:40,M:40,L:30}));await f.refresh();await m.refresh();await a.refresh();await h.refresh();
  add('close404-floor',await f.close('PO-404',{}));
  add('close404-floor-reason',await f.close('PO-404',{reason:'ten pieces lost in the line',cause:'lost_in_line'}));
  add('close404-checker',await q.close('PO-404',{reason:'ten pieces lost in the line',cause:'lost_in_line'}));
  add('close404-mgr-noreason',await m.close('PO-404',{}));
  add('close404-mgr-badcause',await m.close('PO-404',{reason:'ten pieces lost in the line',cause:'weather'}));
  add('close404-mgr-short-reason',await m.close('PO-404',{reason:'x',cause:'lost_in_line'}));
  add('close404-stale',await m.close('PO-404',{expectedRev:99,reason:'ten pieces lost in the line',cause:'lost_in_line'}));
  // an over-count, received by a manager with the override, then closed by the floor / by a manager
  add('recv404-over',await a.receive('PO-404',{S:10,M:10,L:0,XS:0},{override:true}));await a.refresh();await f.refresh();await m.refresh();
  add('close404-over-floor',await f.close('PO-404',{}));
  add('close404-over-mgr-noreason',await a.close('PO-404',{}));
  add('close404-over-mgr',await a.close('PO-404',{reason:'ten over, kept on purpose',cause:'other'}));
  // PO-402: 198 of 200 = inside 2 %: the floor closes it
  add('recv402',await f.receive('PO-402',{XS:20,S:40,M:60,L:50,XL:20,'2XL':8}));await f.refresh();
  add('close402-floor',await f.close('PO-402',{}));
  // phQcAsk by a checker on PO-403 (60 of 70 wanted)
  add('recv403',await f.receive('PO-403',{S:20,M:20,L:20}));await f.refresh();await h.refresh();
  add('ask403',await h.app.run('phQcAsk("PO-403",{recv:60,want:70},{})'));
  add('ask403-again',await h.app.run('phQcAsk("PO-403",{recv:60,want:70},{})'));
  add('ask403-stale',await h.app.run('phQcAsk("PO-403",{recv:10,want:70},{})'));
  add('ask403-outsider',await mk(S,'arfat').app.run('phQcAsk("PO-403",{recv:60,want:70},{})'));
  // PO-401: lot, sort, rework, close
  add('recv401',await f.receive('PO-401',{XS:5,S:8,M:9,L:5,XL:3}));await f.refresh();
  add('dispose401',await f.dispose('PO-401','S',{passed:5,rafu:3}));await f.refresh();
  add('rework401',await f.rework('PO-401','S',2,'barcode'));await f.refresh();
  add('rework401-toomany',await f.rework('PO-401','S',9,'barcode'));
  add('rework401-from',await f.reworkFrom('PO-401','S','rafu',{fixed:1}));await f.refresh();
  add('close401',await a.close('PO-401',{}));
  // PR 359 (unconditional): a dropped connection books ONE transfer / records ONE sort, on a flow:2 PO and on a legacy PO, switch off
  const unavailable=()=>Object.assign(new Error('The service is currently unavailable.'),{code:'unavailable'});
  await f.refresh();await h.refresh();
  add('recv300',await f.legacyReceive('PO-300',{S:30}));add('recv404b',await f.receive('PO-404',{S:30}));await f.refresh();await h.refresh();
  add('disp300',await h.dispose('PO-300','S',{passed:24}));add('disp404',await h.dispose('PO-404','S',{passed:24}));await f.refresh();await h.refresh();
  for(const po of ['PO-404','PO-300']){
    S.hooks.lostAck=true;add('stn-lost-'+po,await f.transfer(po,{S:6}));await f.refresh();
    S.hooks.ackError=unavailable();add('stn-err-'+po,await f.transfer(po,{S:3}));add('stn-again-'+po,await f.transfer(po,{S:3}));await f.refresh();
    const dbl=await Promise.all([f.transfer(po,{S:1}),f.transfer(po,{S:1})]);add('stn-dbl-a-'+po,dbl[0]);add('stn-dbl-b-'+po,dbl[1]);await f.refresh();
    S.hooks.ackError=unavailable();add('sort-err-'+po,await h.dispose(po,'S',{passed:1}));add('sort-again-'+po,await h.dispose(po,'S',{passed:1}));await h.refresh();
    S.hooks.lostAck=true;add('sort-lost-'+po,await h.dispose(po,'S',{passed:1}));await h.refresh();
  }
  // review 6: the packing and B-stock writers of old (legacy) and new POs, and a void, switch off
  for(const po of ['PO-300','PO-404']){
    add('bs-make-'+po,await h.dispose(po,'S',{bstock:po==='PO-300'?4:9}).catch(e=>({ok:false,msg:String(e)})));await f.refresh();await h.refresh();
    add('box-new-'+po,await f.box(po,'S',2,'__new__').catch(e=>({ok:false,msg:String(e)})));await f.refresh();
    const cs=S.colKeys('bstock_cartons').map(k=>k.split('/').pop()).sort(),c=cs[cs.length-1];
    add('box-open-'+po,await f.box(po,'S',1,c).catch(e=>({ok:false,msg:String(e)})));await f.refresh();
    S.hooks.lostAck=true;add('box-lost-'+po,await f.box(po,'S',1,c).catch(e=>({ok:false,msg:String(e)})));await f.refresh();
    add('box-toomany-'+po,await f.box(po,'S',99,c).catch(e=>({ok:false,msg:String(e)})));
    add('carton-out-'+po,await f.cartonOut(c).catch(e=>({ok:false,msg:String(e)})));add('carton-out-again-'+po,await f.cartonOut(c).catch(e=>({ok:false,msg:String(e)})));await f.refresh();
  }
  add('old-recv-more',await f.legacyReceive('PO-300',{M:5}));S.hooks.lostAck=true;add('old-recv-lost',await f.legacyReceive('PO-300',{M:2}));add('old-recv-toomany',await f.legacyReceive('PO-300',{M:9999}));
  {const lots=S.colKeys('po_qc_lots').map(k=>k.split('/').pop()).sort();
   if(lots.length){add('void-lot-mgr',await m.voidLot(lots[0],'counted twice'));add('void-lot-again',await m.voidLot(lots[0],'counted twice'));add('void-lot-floor',await f.voidLot(lots[lots.length-1],'counted twice'));}}
  // a lot for a PO that does not exist in the store / a bad revision
  add('recv-stale',await f.receive('PO-402',{XS:1},{rev:7}));
  return{log,snap:snapshot(S)};
}

module.exports=async function(){
  const s=suite('qc-v1-off-vs-main');

  s.section('no guard is hidden inside a comment');
  SCAN.forEach(f=>{const p=path.join(REPO,f);if(!fs.existsSync(p))return;
    const c=comments(fs.readFileSync(p,'utf8')),bad=swallowed(c.list);
    s.ok(f+': no comment holds a swallowed if( / throw',bad.length===0,bad.map(b=>'line '+b.line+': '+b.text.slice(0,140)).join(' | '));});
  {const src=fs.readFileSync(path.join(REPO,'js/ph-qc-write.js'),'utf8'),c=comments(src);
    const i=c.code.indexOf('async function phQcClose('),j=c.code.indexOf('\nasync function ',i+10);
    const body=c.code.slice(i,j<0?undefined:j);
    s.ok('phQcClose, comments stripped: the move check still throws',/const mv=[^\n]*phQcMoveProblem\([^\n]*\);\s*\n\s*if\(mv\)throw _phRefuse\('forbidden',mv\);/.test(body),'the if(mv)throw line is not code');
    s.ok('phQcClose, comments stripped: the reason / cause / override-cap checks are code',/PHQC_REASON_MIN/.test(body)&&/PHQC_CLOSE_CAUSES\.indexOf\(cause\)<0/.test(body)&&/PHQC_OVERRIDES_MAX/.test(body)&&/if\(!phCanManage\(a\.u\)\)throw/.test(body));}

  s.section('the move check in phQcClose is live (switch off)');
  {CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;
    const S=makeStore();seed(S);
    // a test copy of the rules table that refuses every `close` move: phQcClose must then refuse, with the table's own words
    const mut={'js/ph-write.js':[["function phQcMoveProblem(from,to,action,u){","function phQcMoveProblem(from,to,action,u){if(action==='close')return'MOVE REFUSED BY THE TABLE';"]]};
    const f=makeDevice(S,'faizan','f',{extraFiles:EXTRA,mut});await f.refresh();
    await f.receive('PO-401',{XS:5,S:8,M:9,L:5,XL:3});await f.refresh();
    const r=await f.close('PO-401',{});
    s.ok('a refusing move table stops the close: forbidden, nothing closed',!r.ok&&r.code==='forbidden'&&/MOVE REFUSED/.test(r.msg)&&S.get('po_qc_recon/PO-401').status!=='closed',J(r));
  }

  /* review 9, T2: the switch-off guards are pinned by MUTATION. Each entry takes one guard out of the source text; the named check must then FAIL
     (and pass on the real source). Before review 9 none of these was caught by this suite. */
  s.section('T2 switch OFF: the station role gates, the bell and the retry, each pinned by a mutation');
  {
    const GFILES=['js/auth.js','js/ph-core.js','js/ph-data.js','js/qc-dept.js','js/qc-flow.js','js/qc-v1-write.js','js/embellishments.js','js/production.js','js/ph-write.js','js/ph-qc-write.js'];
    const harness=require('./harness'),vm=require('vm');
    const loadG=(sess,mut,srcOf)=>{
      const a=harness.loadApp({files:[],session:sess,globals:{currentPage:'qc-dept',STAGES:[],localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
      for(const f of GFILES){let src=(srcOf&&srcOf(f))||fs.readFileSync(path.join(REPO,f),'utf8');
        ((mut||{})[f]||[]).forEach(([x,y])=>{if(src.indexOf(x)<0)throw new Error('mutation target missing in '+f+': '+x);src=src.split(x).join(y);});
        vm.runInContext(src,a.ctx,{filename:f});}
      return a;};
    const QS={u:'qcteam',name:'QC Team',role:'worker',uid:'u1'},PS={u:'packing',name:'Packing Team',role:'packing',uid:'u2'},SM={u:'shahmeer',name:'Shahmeer',role:'worker',uid:'u3'};
    const ASK=[{id:'PO-1',flow:2,packingReceipts:[{qty:1}],qcAsk:{at:1,recv:1,want:2,readBy:[],byName:'x'}}];
    const CHECKS={
      bell:m=>{const a=loadG(SM,m),n=(u)=>a.run('phQcAskBells('+J(ASK)+','+J(u)+').length');return['shahmeer','haris','faizan','qcteam','packing'].every(u=>n(u)===0)&&['afnan','ammar','mustafa'].every(u=>n(u)===1);},
      phCanQc:m=>{const a=loadG(QS,m);return a.run('phCanQc("qcteam")')===false&&a.run('phCanQc("packing")')===false&&a.run('phCanQc("haris")')===true;},
      qcdAccess:m=>{const a=loadG(QS,m);return a.run('qcdCanSee("qcteam")')===false&&a.run('qcdCanSee("packing")')===false&&a.run('qcdCanSee("haris")')===true;},
      isQCWorker:m=>loadG(QS,m).run('isQCWorker()')===false,
      isPacking:m=>loadG(PS,m).run('isPacking()')===false,
      stockWriter:m=>{const a=loadG(PS,m);return a.run('_qcStockWriter()')===false&&a.run('_qcStockWriter(true)')===false;},
      retry:m=>{const a=loadG(SM,m);return a.run('_qcAgain({code:"permission-denied"},0)')===false&&a.run('_qcAgain({code:"aborted"},0)')===true;},
      mintRetry:m=>loadG(SM,m).run('_qcSwitchOn()')===false
    };
    const MUTS=[
      ['bell',{'js/ph-qc-write.js':[["&&qcv1On(u)===true)out.push(u)",")out.push(u)"]]}],
      ['phCanQc',{'js/ph-data.js':[["||(_PH_QC_STATION_USERS.indexOf(w)>-1&&typeof qcv1On==='function'&&qcv1On(w)===true)","||_PH_QC_STATION_USERS.indexOf(w)>-1"]]}],
      ['qcdAccess',{'js/qc-dept.js':[["&&typeof qcv1On==='function'&&qcv1On(w)===true?QCD_STATION_USERS[w]:null","?QCD_STATION_USERS[w]:null"]]}],
      ['isQCWorker',{'js/embellishments.js':[["||(session.u==='qcteam'&&typeof qcv1On==='function'&&qcv1On('qcteam')===true)","||session.u==='qcteam'"]]}],
      ['isPacking',{'js/auth.js':[["&& !authStationOff(session.u)","&&true"]]}],
      ['stockWriter',{'js/production.js':[["(session.role==='packing'&&typeof isPacking==='function'&&isPacking()!==true?'':session.role)","session.role"]]}],
      ['retry',{'js/production.js':[["e.code==='permission-denied'&&n<5&&_qcSwitchOn()","e.code==='permission-denied'&&n<5"]]}],
      ['mintRetry',{'js/production.js':[["function _qcSwitchOn(){return typeof qcv1On==='function'&&","function _qcSwitchOn(){return true||typeof qcv1On==='function'&&"]]}]
    ];
    for(const [name,mut] of MUTS){
      let real,caught;
      try{real=CHECKS[name]();}catch(e){real='threw '+String(e&&e.message).slice(0,160);}
      s.ok('T2 '+name+': the real source passes the switch-off check',real===true,String(real));
      try{caught=CHECKS[name](mut);}catch(e){caught=false;}
      s.ok('T2 '+name+': with that guard taken out the check FAILS (the mutation is caught)',caught===false,'the mutated source still passed');
    }
  }

  s.section('switch OFF: every answer and every document equals the code before the v1 commits');
  const files=['js/pos.js','js/production.js','js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-qc-write.js','js/qc-write.js','js/vendor-pass.js'];
  const base={};let have=true;files.forEach(f=>{const t=baseSrc(f,BASE);if(t===null)have=false;base[f]=t;});
  if(!have){console.log('  SKIP differential: git history for '+BASE.slice(0,7)+' is not available here (shallow clone?)');return s;}
  const mkBase=(S,u)=>makeDevice(S,u,u,{srcOf:f=>base[f]});
  const mkNow=(S,u)=>makeDevice(S,u,u,{extraFiles:EXTRA});
  const A=await story(mkBase),B=await story(mkNow);
  A.log.forEach((row,i)=>{const b=B.log[i];s.ok('same answer: '+row[0]+' ('+(row[1].ok?'ok':(row[1].code||'refused'))+')',J(row)===J(b),J(row)+' vs '+J(b));});
  s.ok('the story covered refusals and successes (so the comparison means something)',A.log.filter(r=>r[1].ok).length>=8&&A.log.filter(r=>!r[1].ok).length>=8,J(A.log.map(r=>r[1].ok)));
  const ka=Object.keys(A.snap).sort(),kb=Object.keys(B.snap).sort();
  s.ok('the same documents exist',J(ka)===J(kb),J(ka.filter(k=>kb.indexOf(k)<0))+' / '+J(kb.filter(k=>ka.indexOf(k)<0)));
  ka.forEach(k=>{if(J(A.snap[k])!==J(B.snap[k]))s.ok('document '+k+' is equal',false,J(A.snap[k])+' vs '+J(B.snap[k]));});
  s.ok('every shared document is equal',ka.every(k=>J(A.snap[k])===J(B.snap[k])));
  return s;
};

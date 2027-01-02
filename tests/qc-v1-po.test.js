/* QC flow v1, PO in QC (js/qc-v1-po.js): who sees which button, what each save sends, refusals, cancel, double click, offline, search, and the switch.
   Page, data and fake writers: tests/qc-v1-manager.test.js. Made-up data. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness.js'),{load,data,T}=require('./qc-v1-manager.test.js'),{until,tick,NOW,DAY}=T,J=JSON.stringify;
const src=fs.readFileSync(path.join(__dirname,'..','js/qc-v1-po.js'),'utf8');
const W='-'+(NOW-3600000)+'-bbbb';
const E=(id,type,o)=>Object.assign({id,poId:'PO-505',type,status:'live',at:NOW-3600000,by:'qcteam',byName:'Checker A (QC Team)',size:'M',total:3},o);
const ENTRIES=()=>[E('PO-505-R'+W,'receive',{sizes:{M:20},total:20,size:undefined}),E('PO-505-D'+W,'disp',{buckets:{passed:17,rafu:3},total:20,fault:'other',note:'other: sleeve inside out [emp x1]'}),
  E('PO-505-W'+W,'rework',{outcome:'fixed',total:2}),E('PO-505-W'+W.slice(0,-1)+'c','rework',{outcome:'failed',total:1,fault:'fabric'}),E('PO-505-U'+W.slice(0,-1)+'c','rework_undo',{undoes:'PO-505-W'+W.slice(0,-1)+'c',total:1,reason:'typed wrong'})];
module.exports=async function(){
  const s=suite('qc-v1-po'),eq0=s.eq.bind(s);s.eq=(n,a,b)=>eq0(n,a===undefined?a:J(a),b===undefined?b:J(b));
  const LOT='PO-505-'+(NOW-DAY)+'-aaaa';

  s.section('the list');
  {
    const a=load('qcteam');await a.go('po');
    s.ok('open POs, closed ones only by search',/PO-505/.test(a.text())&&!/PO-508/.test(a.text()));
    const q=a.dom.find('qcspo-q'),find=async v=>{q.value=v;a.dom.dispatch(q,'input');await tick(10);return a.text();};
    s.eq('nothing is read for a search nobody made',a.ctx.__b.length,0);
    s.ok('a closed PO is found',/PO-508/.test(await find('508')));
    s.ok('by article',/PO-505/.test(await find('article 505'))&&!/PO-501/.test(a.text()));
    s.ok('by bundle number, also one that is not received',/bundle 22/.test(await find('22'))&&/PO-505/.test(a.text()));
    const n=a.ctx.__b.length;await find('21');s.eq('each PO\'s bundles are read once',a.ctx.__b.length,n);
    s.ok('nothing found says so',/No PO found/.test(await find('zzz')));
    await find('505');a.press('Open PO-505');s.ok('opens the PO',a.R("qcsHere('po')&&_qcs.arg")==='PO-505');
  }

  s.section('the head, and the next step per role');
  {
    const next=async(u,id,o)=>{const a=load(u,o);await a.go('po',id);return a;};
    let a=await next('qcteam','PO-506');s.ok('checker, nothing counted: count',a.btns('Count bundles بنڈل گنیں').length===1&&/No due date until the first lot arrives/.test(a.text()));
    a.press('Count bundles بنڈل گنیں');s.eq('with this PO',a.R('_qcs.id+" "+_qcs.arg'),'ck-recv PO-506');
    a=await next('qcteam','PO-504',{pend:{M:5}});s.ok('checker, all counted: sort',a.btns('Sort چھانٹی').length===1);
    a=await next('qcteam','PO-508',{rework:{M:2}});s.ok('checker, closed with rework left: rework',a.btns('Rework دوبارہ کام').length===1);
    a=await next('qcteam','PO-501');s.ok('checker, asked: told when',/The manager was asked to close it on/.test(a.text()));
    for(const id of ['PO-501','PO-504','PO-505','PO-506','PO-508']){a=await next('qcteam',id);s.ok('checker on '+id+': no close, lock, reopen or data check',!a.btns('Close the count').length&&!/Manager and owner only/.test(a.text())&&!/Lock cut|Reopen|QC data check/.test(a.text()));}
    a=await next('shahmeer','PO-501');s.ok('manager: who asked, and Close',/Checker A \(QC Team\) asked you to close it/.test(a.text()));a.press('Close the count');s.eq('opens the count of this PO',a.R('_qcs.id+" "+_qcs.arg'),'mg-short PO-501');
    s.ok('the manager has no reopen and no data check',!/Reopen|QC data check/.test((await next('shahmeer','PO-508')).text()));
    a=await next('mustafa','PO-508');s.ok('the Operations Manager has the data check, not reopen',a.btns('QC data check').length===1&&!a.btns('Reopen').length);
    a=await next('afnan','PO-505');s.ok('due: three working days after the first lot',/Due .*, 3 working days after the first lot was received \(Tue 15 Dec\)/.test(a.text())&&/No count allowance/.test(a.text()),a.text().slice(0,500));
    a=await next('afnan','PO-507');s.ok('an older count keeps its allowance, and the page says so',/Opened under the older rule: 2 percent allowance/.test(a.text())&&!/No count allowance/.test(a.text()));
    a=await next('afnan','PO-999');s.ok('a PO that is not there is an error, not an empty PO',/Not read|not|could/.test(a.text())&&!/Lot 1/.test(a.text())&&!a.btns('Reopen').length);
  }

  s.section('lots');
  {
    let a=load('shahmeer');await a.go('po','PO-505');s.ok('the QC manager: Void on a lot of another login too',a.btns('Void Lot 1').length===1&&!/A lot without a Void button/.test(a.text()));
    a=load('haris');await a.go('po','PO-505');s.ok('a checker: no Void on another login\'s lot, and who can',!a.btns('Void Lot 1').length&&/The QC manager, the Operations Manager or an owner can void it/.test(a.text()),a.text());
    a=load('mustafa');await a.go('po','PO-508');s.ok('a closed PO offers no Void',!a.btns('Void Lot 1').length&&/An owner can reopen it first/.test(a.text()));
    await a.go('po','PO-505');a.press('Void Lot 1');a.press('Void lot');s.ok('a reason first',/Write a reason of 3 or more characters/.test(a.text())&&!a.calls.length);
    a.type('TEXTAREA','no');a.press('Void lot');s.ok('two characters are not enough',!a.calls.length);a.press('Cancel');s.ok('cancel',!a.dlg()&&!a.calls.length);
    a.press('Void Lot 1');a.type('TEXTAREA','wrong PO');a.twice('Void lot');await until(()=>a.toasts.length,'the void');s.eq('one call: lot, reason, revision on screen',a.calls,[{name:'voidLot',args:[LOT,'wrong PO',{expectedRev:7}]}]);
    const why='12 pieces of it are sorted already.';a=load('mustafa',{res:{voidLot:{ok:false,code:'refused',error:why}}});await a.go('po','PO-505');a.press('Void Lot 1');a.type('TEXTAREA','wrong PO');a.press('Void lot');await until(()=>a.text().includes(why),'the refusal');s.ok('refusal: the writer\'s words, box open, text kept',!!a.dlg()&&!a.toasts.length&&a.dom.all(a.dlg(),n=>n.tagName==='TEXTAREA')[0].value==='wrong PO');
    a=load('mustafa');await a.go('po','PO-505');a.press('Void Lot 1');a.type('TEXTAREA','wrong PO');a.ctx.navigator.onLine=false;a.press('Void lot');await tick(5);s.ok('offline: nothing sent',/No connection/.test(a.text())&&!a.calls.length);
    a=load('claude');await a.go('po','PO-505');s.ok('the test login has no Void, no lock, no close that saves',!a.btns('Void Lot 1').length&&!a.btns('Lock cut').length);
  }

  s.section('bundles and entries');
  {
    let a=load('shahmeer');await a.go('po','PO-501');a.press('Bundles');await tick(5);a.R('qcsRepaint(true)');const t=a.text();s.ok('OK, short, waiting',/OK/.test(t)&&/Short 2/.test(t)&&/Waiting/.test(t));a.press('Decide on a bundle that never came');s.eq('to the decision, on this PO',a.R('_qcs.id+" "+_qcs.arg'),'mg-bundles PO-501');
    a=load('qcteam');await a.go('po','PO-501');a.press('Bundles');await tick(5);s.ok('a checker decides nothing',!a.btns('Decide on a bundle that never came').length);
    const ent=async u=>{const x=load(u,{entries:ENTRIES()});await x.go('po','PO-505');x.press('Entries');return x;};
    a=await ent('mustafa');const e=a.text();
    s.ok('receive and sort say what they are, with the typed fault, without the tag',/Received 20 pieces \(M 20\)/.test(e)&&/Sorted 20 pieces of M \(17 passed, 3 rafu\), fault: other, sleeve inside out/.test(e)&&!/\[emp/.test(e),e);
    s.ok('rework is never called sorted',/Rework fixed: 2 pieces of M/.test(e)&&/Rework failed, to B-stock: 1 piece of M, fault: Holes, stain or fabric/.test(e)&&/Rework result taken back: 1 piece of M/.test(e)&&(e.match(/Sorted/g)||[]).length===1);
    const lab=p=>a.dom.all(a.dom.body,n=>n.tagName==='BUTTON'&&String(n.getAttribute('aria-label')||'').indexOf(p)===0).map(n=>n.getAttribute('aria-label'));
    s.eq('Void on receive and sort only, Undo on a rework that still stands',[lab('Void: ').length,lab('Undo: ')],[2,['Undo: Rework fixed: 2 pieces of M']]);
    a.press(lab('Void: Sorted')[0]);a.type('TEXTAREA','sorted wrong');a.twice('Void entry');await until(()=>a.calls.length&&!a.dlg(),'the entry void');s.eq('entry void',a.calls,[{name:'voidEntry',args:['PO-505-D'+W,'sorted wrong',{expectedRev:7}]}]);
    a.press(lab('Undo: ')[0]);a.type('TEXTAREA','nope');a.press('Undo rework');s.ok('an undo needs 5 characters',a.calls.length===1);a.type('TEXTAREA','not fixed at all');a.press('Undo rework');await until(()=>a.calls.length===2,'the undo');s.eq('undo',a.calls[1],{name:'undo',args:['PO-505-W'+W,'not fixed at all',{}]});
    a=await ent('shahmeer');s.ok('the QC manager is offered what the writer takes: every void, no undo of another login',lab('Void: ').length===2&&!lab('Undo: ').length&&/undone by the Operations Manager or an owner/.test(a.text()),lab('Void: ').join());
  }

  s.section('a lost answer, and the name on a void');
  {
    const lost={ok:false,code:'offline',error:'No connection. This needs to be online (a transaction cannot be queued) - try again when the connection is back.'};
    const one=async(u,id,press,button,res,doc,toast)=>{const a=load(u,{entries:ENTRIES(),res:{[res]:lost}}),asked=[];await a.go('po',id);a.ctx.getDoc=async r=>{asked.push(r.path);return{exists:()=>!!doc,data:()=>doc,metadata:{fromCache:false}};};press(a);a.type('TEXTAREA','typed it wrong');a.press(button);await until(()=>a.toasts.length,toast);await until(()=>!a.dlg(),'the box');s.ok(res+': found on the server, told once',a.toasts.length===1&&a.calls.length===1,J(a.toasts));return asked[0];};
    const ent=p=>a=>{a.press('Entries');a.press(a.dom.all(a.dom.body,n=>n.tagName==='BUTTON'&&String(n.getAttribute('aria-label')||'').indexOf(p)===0)[0].getAttribute('aria-label'));};
    s.eq('void a lot',await one('mustafa','PO-505',a=>a.press('Void Lot 1'),'Void lot','voidLot',{status:'void'},'the void'),'po_qc_lots/'+LOT);
    s.eq('void an entry',await one('mustafa','PO-505',ent('Void: Sorted'),'Void entry','voidEntry',{status:'void'},'the void'),'po_qc_entries/PO-505-D'+W);
    s.eq('undo',await one('mustafa','PO-505',ent('Undo: '),'Undo rework','undo',{status:'live'},'the undo'),'po_qc_entries/PO-505-U'+W);
    s.eq('reopen',await one('afnan','PO-508',a=>a.press('Reopen'),'Reopen PO','reopen',{status:'reopened'},'the reopen'),'po_qc_recon/PO-508');
    const a=load('qcteam',{entries:ENTRIES()});await a.go('po','PO-505');a.press('Void Lot 1');s.ok('the history keeps who did it: no word about the login',/The history keeps who did it/.test(a.dlg().textContent)&&!/shows the login/.test(a.dlg().textContent));
    s.eq('an older PO keeps the login: said',[a.R("qcsNameNote({flow:1},'the void')"),a.R("qcsNameNote({flow:2},'the void')")],['This is an older PO: your PIN is checked, but the void shows the login, not your name.','']);
    const b=load('mustafa');await b.go('po','PO-505');b.press('Void Lot 1');s.ok('on a manager\'s own login the login is the person: not said',!/shows the login/.test(b.dlg().textContent));
  }

  s.section('a closed PO says how it was closed, never what is to go');
  {
    const shut=async(u,screen,sizes,recon)=>{data.shut={sizes,recon};try{const a=load(u);await a.go(screen,'PO-508');return a.text();}finally{data.shut=null;}};
    const ov={closedAt:NOW-DAY,overrides:[{kind:'close_short',at:NOW-9*DAY,reason:'an older close',cause:'other'},{kind:'close_short',at:NOW-DAY,by:'mustafa',byName:'Manager B',reason:'two never came',cause:'lost_in_line'}]},S={S:10,M:20,L:18};
    let t=await shut('mustafa','po',S,ov);s.ok('short: by whom and why',/48 of 50 counted\. Closed 2 short\./.test(t)&&/Closed on .* by Manager B\. Cause: Lost in .*\. Reason: two never came\./.test(t)&&!/to go|older close|No count allowance/.test(t),t.slice(0,700));
    t=await shut('mustafa','po',{S:10,M:20,L:21});s.ok('over, no reason stored',/51 of 50 counted\. Closed 1 over\./.test(t)&&!/to go|Reason:/.test(t),t.slice(0,500));
    t=await shut('mustafa','po',{S:10,M:20,L:20});s.ok('exact',/50 of 50 counted\. Closed, exact count\./.test(t)&&!/to go/.test(t),t.slice(0,500));
    t=await shut('shahmeer','mg-short',S,ov);s.ok('the list of counts to close says the same',/PO-508 is closed\s*48 of 50 counted\. Closed 2 short\./.test(t)&&/two never came/.test(t)&&!/to go/.test(t),t.slice(0,500));
  }

  s.section('history, reopen, lock, data check');
  {
    let a=load('afnan',{hist:{'PO-508':[{type:'qc_closed_short',at:NOW,byName:'Manager B',reason:'two lost',data:{cause:'lost_in_line'}},{type:'qc_bundle_decision',at:NOW-1,byName:'Manager A',data:{decision:'remake',bundles:['4']}}]}});await a.go('po','PO-508');
    s.eq('the history of this PO is not read before its tab is opened',a.hist.filter(x=>x==='PO-508').length,0);a.press('History');await until(()=>/two lost/.test(a.text()),'history');s.ok('plain words',/Closed short or over, Lost in the line\. two lost/.test(a.text())&&/Bundle decision \(Remake, waits for the new bundle\): bundle 4/.test(a.text()));const n=a.hist.length;a.R('qcsRepaint(true);qcsRepaint(true)');s.eq('a repaint reads nothing',a.hist.length,n);
    a.press('Reopen');a.type('TEXTAREA','oops');a.press('Reopen PO');s.ok('reopen: 5 characters',!a.calls.length);a.type('TEXTAREA','count it again');a.twice('Reopen PO');await until(()=>a.toasts.length,'the reopen');s.eq('reopen: one call',a.calls,[{name:'reopen',args:['PO-508',{expectedRev:7,reason:'count it again'}]}]);
    a=load('afnan',{hist:{'PO-508':'down'}});await a.go('po','PO-508');a.press('History');await until(()=>/read failed/.test(a.text()),'the error');s.ok('history not read: said, with a retry',a.btns('Try again').length===1);
    a=load('mustafa');await a.go('po','PO-505');s.ok('the count is opened already: no Lock cut',!a.btns('Lock cut').length);await a.go('po','PO-506');s.ok('no count opened yet: Lock cut',a.btns('Lock cut').length===1);
    a.R("phqcCutActions=function(){return{lock:{on:true},relock:{on:false,why:'afloat.why_relock_owner'},adopt:null};};var __asked=[];phqcLockAsk=function(id,b){__asked.push(id+' '+b);return true;};qcsRepaint(true)");
    a.press('Lock cut');s.eq('Lock cut opens today\'s dialog, over this page',[a.R('__asked'),a.R('_phqcHost===_QCSPO_HOST')],[['PO-506 qcspo-lock'],true]);s.ok('a cut action that is not theirs is off, with the reason',a.btns('Replace the cut numbers')[0].disabled);
    a.R("var __n=0;qcdcOpen=function(){__n++;document.getElementById('qcd-host').textContent='check';}");a.press('QC data check');s.ok('the data check paints inside its own dialog',a.R('__n')===1&&/check/.test(a.dlg().textContent)&&/Lot|PO in QC/.test(a.dom.find('qcs-host').textContent));
    // the real check, its box closed while it still reads: the page must stay
    for(const again of[false,true]){
      const c=load('mustafa');await c.go('po','PO-508');let free;c.ctx.__gate=new Promise(r=>{free=r;});c.R('qcdcLoad=async function(){await __gate;return{status:"error",message:"late answer"};}');
      c.press('QC data check');await tick(3);c.key('Escape');if(again)c.press('QC data check');free();await tick(10);
      if(again){c.ctx.__gate=new Promise(r=>{free=r;});c.press('Retry');await tick(3);c.key('Escape');free();await tick(10);s.ok('closed during a retry: the page stays',!!c.dom.find('qcs-host')&&!c.dlg());c.press('QC data check');await tick(10);}
      s.ok('data check closed during its read'+(again?' and opened again: it draws in the new box':': the page stays'),!!c.dom.find('qcs-host')&&/PO-508/.test(c.dom.find('qcs-host').textContent)&&(again?!!c.dlg()&&/late answer|could not|error/i.test(c.dlg().textContent):!c.dlg()&&!/late answer/.test(c.dom.main.textContent)),c.text().slice(0,400));
    }
  }

  s.section('the switch');
  {
    const off=load('mustafa',{on:false});off.dom.main.textContent='';off.ctx.qcdRenderPage(off.dom.main);await tick(20);off.R("qcsGo('po','PO-505')");
    s.ok('off: nothing of it is drawn, read or sent',!off.dom.byClass(off.dom.body,'qcs').length&&!off.hist.length&&!off.calls.length);
    s.ok('no em dash, and no login or person named',!/\u2014/.test(src)&&!/'(haris|qcteam|faizan|shahmeer|mustafa|ammar|afnan|claude)'/.test(src));
  }
  return s;
};

/* QC flow v1: the B-stock boxing writer bstockAssign(fbKey, size, opts) as the EXISTING screen calls it, with the REAL writer over the fake Firestore (no stub), on both paths.
   The screen's Box button calls window.bstockAssign('<fbKey>','<size>') with two arguments and reads bs-qty-/bs-carton- from the page (js/production.js, renderBstock). Since review 3 (finding 7, commit
   328247e8) a save needs the PIN of the person who does it when the switch is on. What broke: with the switch ON the old two-argument call on a STATION login (Packing Team) was refused
   with "Enter your PIN first" and the writer answered NOTHING (undefined), so a screen that awaited a result had nothing to show and one that stubbed the writer never saw it.
   Now (switch ON): a result is returned ({ok:true,...} | {ok:false,code,error}); a missing PIN is asked through the PIN keypad the screen registered (qcv1SetKeypad) and, when no keypad is registered,
   refused with one plain sentence and code 'pin' (nothing written). opts.pin still wins. A manager's own login needs no PIN. Switch OFF: exactly as before (two arguments, page form, no answer). */
'use strict';
const {suite}=require('./harness');
const {makeStore}=require('./qc-m0-fs');
const {makeDevice,seed,CLOCK}=require('./qc-m0-kit');
const J=JSON.stringify;
const EXTRA=['js/qc-flow.js','js/qc-v1-write.js','js/qc-v1-pin.js'];
const ON={'js/qc-v1-write.js':[['const QCV1_ALL=false;','const QCV1_ALL=true;']],
  'js/ph-data.js':[["Object.freeze(['faizan','haris','shahmeer'])","Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]]};
const b64=o=>Buffer.from(J(o)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const BASIT=['23emq8kecqo1G7P7eO68','Basit','packing'];
const stampFor=(station)=>({employeeId:BASIT[0],stamp:b64({employeeId:BASIT[0],name:BASIT[1],role:BASIT[2],station,iat:CLOCK.t,exp:CLOCK.t+300000})+'.sig'});
const fresh=()=>{CLOCK.t=Date.UTC(2026,11,17,4,0,0);CLOCK.frozen=false;const S=makeStore();seed(S);const po=S.get('pos/PO-404');po.qcDispositions=[{kind:'bstock',size:'S',qty:10,id:'x1',at:1,by:'x'}];S.put('pos/PO-404',po);return S;};
const mk=async(S,u,on)=>{const d=makeDevice(S,u,u,{extraFiles:EXTRA,mut:on?ON:undefined});await d.refresh();return d;};
const fillAndCall=async(d,expr)=>{d.el('bs-qty-PO-404-S',5);d.el('bs-carton-PO-404-S','__new__');d.app.ctx.__n0=d.app.state.toasts.length;const r=await d.app.run(expr);return{r,toast:d.toast()};};

module.exports=async function(){
  const s=suite('qc-v1-bstock-args');

  s.section('switch OFF: the two-argument call of the screen, as before');
  {
    const S=fresh(),d=await mk(S,'packing',false);
    const {r,toast}=await fillAndCall(d,'window.bstockAssign("PO-404","S")');
    s.ok('boxes 5 S into a new carton with no PIN asked',/CTN-\d+ ✓/.test(toast)&&S.colKeys('bstock_items').length===1,toast);
    s.eq('answers nothing (as on main)',r,undefined);
    const {r:r3}=await fillAndCall(d,'window.bstockAssign("PO-404","S",{pin:{employeeId:"x",stamp:"y"}})');
    s.eq('a PIN passed while the switch is off is not read, and still answers nothing',r3,undefined);
    s.eq('(two boxes in all)',S.colKeys('bstock_items').length,2);
  }

  s.section('switch ON, the Packing Team login, the old two-argument call and no keypad registered');
  {
    const S=fresh(),d=await mk(S,'packing',true);
    const {r,toast}=await fillAndCall(d,'window.bstockAssign("PO-404","S")');
    s.ok('answers a result: not ok, code pin, one plain sentence that says what to do',r&&r.ok===false&&r.code==='pin'&&/PIN/.test(r.error)&&/Nothing was boxed/.test(r.error),J(r));
    s.ok('the same sentence is on the screen',toast===r.error,toast);
    s.eq('nothing was written (no item, no carton)',J([S.colKeys('bstock_items').length,S.colKeys('bstock_cartons').length]),J([0,0]));
    s.eq('no carton number was used',S.get('counters/main').bstock_carton,5);
  }

  s.section('switch ON, the PIN passed by the caller (opts.pin)');
  {
    const S=fresh(),d=await mk(S,'packing',true);
    const {r}=await fillAndCall(d,'window.bstockAssign("PO-404","S",'+J({pin:stampFor('packing')})+')');
    s.ok('boxed: a result with the carton and the quantity',r&&r.ok===true&&/^CTN-/.test(r.cartonId)&&r.qty===5&&r.size==='S'&&/^BSI-/.test(r.itemId),J(r));
    const it=S.get('bstock_items/'+r.itemId);
    s.ok('the box names the person (Basit), not only the login',/Basit/.test(it.assignedBy),it.assignedBy);
    const x=await fillAndCall(d,'window.bstockAssign("PO-404","S",'+J({pin:{employeeId:BASIT[0],stamp:'junk'}})+')');
    s.ok('a junk stamp is refused with the writer\'s own sentence and a code',x.r&&x.r.ok===false&&x.r.error===x.toast&&!!x.r.code,J(x.r));
    const y=await fillAndCall(d,'window.bstockAssign("PO-404","S",'+J({pin:stampFor('qcteam')})+')');
    s.ok('a stamp made on another login is refused',y.r&&y.r.ok===false&&/another login/.test(y.r.error),J(y.r));
    s.eq('(still one box)',S.colKeys('bstock_items').length,1);
  }

  s.section('switch ON, a keypad registered by the screen (qcv1SetKeypad): the writer asks through qcv1GetPin itself');
  {
    const S=fresh(),d=await mk(S,'packing',true);
    let asked=0,typed='4821';d.app.ctx.auth.currentUser.getIdToken=async()=>'tok';
    d.app.ctx.fetch=async(url,init)=>{const b=JSON.parse(init.body);return b.pin==='4821'?{ok:true,status:200,json:async()=>({ok:true,stamp:stampFor('packing').stamp,expiresAt:CLOCK.t+300000})}:{ok:false,status:401,json:async()=>({ok:false,code:'wrong',error:'Wrong PIN.'})};};
    d.app.ctx.__keypad=async(q)=>{asked++;d.app.ctx.__q=q;return{employeeId:BASIT[0],pin:typed};};
    d.app.run('qcv1SetKeypad(__keypad)');
    const a=await fillAndCall(d,'window.bstockAssign("PO-404","S")');
    s.ok('the keypad was asked once, for this login; the box is saved',asked===1&&a.r&&a.r.ok===true&&S.colKeys('bstock_items').length===1,J(a.r));
    s.ok('the keypad is told the login and why',d.app.ctx.__q.station==='packing'&&/box/i.test(d.app.ctx.__q.reason),J(d.app.ctx.__q));
    typed='000000';
    const b=await fillAndCall(d,'window.bstockAssign("PO-404","S")');
    s.ok('a wrong PIN: refused with the server\'s sentence, nothing written, asked again next time',b.r&&b.r.ok===false&&b.r.code==='pin'&&/Wrong PIN/.test(b.r.error)&&S.colKeys('bstock_items').length===1&&asked===2,J(b.r));
    d.app.ctx.__keypad2=async()=>null;d.app.run('qcv1SetKeypad(__keypad2)');
    const c=await fillAndCall(d,'window.bstockAssign("PO-404","S")');
    s.ok('a cancelled keypad: refused, nothing written',c.r&&c.r.ok===false&&c.r.code==='pin'&&S.colKeys('bstock_items').length===1,J(c.r));
    let asked3=0;d.app.ctx.__keypad3=async()=>{asked3++;return{employeeId:BASIT[0],pin:'4821'};};d.app.run('qcv1SetKeypad(__keypad3)');
    await fillAndCall(d,'window.bstockAssign("PO-404","S",'+J({pin:stampFor('packing')})+')');
    s.eq('opts.pin given: the keypad is not asked',asked3,0);
  }

  s.section('switch ON, a manager\'s own login needs no PIN');
  {
    const S=fresh(),d=await mk(S,'shahmeer',true);
    const {r}=await fillAndCall(d,'window.bstockAssign("PO-404","S")');
    s.ok('boxed with the two-argument call, a result returned',r&&r.ok===true,J(r));
  }

  s.section('switch ON: the other refusals answer a result too (the toast text is the error)');
  {
    const S=fresh(),d=await mk(S,'shahmeer',true);
    d.el('bs-qty-PO-404-S',0);d.el('bs-carton-PO-404-S','__new__');
    let r=await d.app.run('window.bstockAssign("PO-404","S")');
    s.ok('no quantity',r&&r.ok===false&&r.code==='invalid'&&/quantity/.test(r.error)&&d.toast()===r.error,J(r));
    d.el('bs-qty-PO-404-S',50);
    r=await d.app.run('window.bstockAssign("PO-404","S")');
    s.ok('more than is waiting to be boxed: the live figure, nothing saved',r&&r.ok===false&&r.code==='refused'&&/Only 10 pcs of size S/.test(r.error)&&d.toast()===r.error&&S.colKeys('bstock_items').length===0,J(r));
    r=await d.app.run('window.bstockAssign("PO-999","S")');
    s.ok('unknown PO',r&&r.ok===false&&r.code==='missing',J(r));
    const n=await mk(S,'umair',true);
    r=await n.app.run('window.bstockAssign("PO-404","S")');
    s.ok('a login outside the QC flow (Fulfilment) is refused exactly as before: the toast, no result',r===undefined&&/cannot record this/.test(n.toast())&&S.colKeys('bstock_items').length===0,J(r)+' '+n.toast());
  }
  return s;
};

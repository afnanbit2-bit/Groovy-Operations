/* QC flow v1: the PIN CLIENT (Jan 2027). Names qcv1 / _qcv1 / QCV1_. Classic script, loaded after js/qc-flow.js and js/qc-v1-write.js. No screen, no keypad.
   What it does: asks the server function netlify/functions/qc-pin.js (POST, the signed-in login's Firebase ID token) to check a person's PIN and hands back the
   5-minute stamp {employeeId, stamp} that every v1 writer takes as `opts.pin`. The PIN is typed and checked by the SERVER at EVERY save (Ammar's rule; outside review 3,
   finding 6): nothing is kept between saves, so a wrong PIN can never ride on an earlier right one.
     qcv1GetPin(opts)   -> {ok:true, pin:{employeeId, stamp}, expiresAt} | {ok:false, code, error, triesLeft?, lockedUntil?}   (wrong: triesLeft = tries before the lock; locked for 15 minutes: lockedUntil = ms epoch)
                           opts.askPin  async ({employeeId?, station, reason?}) -> {employeeId, pin} | null (cancelled). THE SCREEN SUPPLIES IT (the keypad; or registers it once with qcv1SetKeypad); a test passes a fake.
                           opts.employeeId  only a hint for the keypad (who is expected); the PIN is asked and sent to the server every time.
                           opts.now / opts.fetch / opts.idToken: test seams (default Date.now, fetch, auth.currentUser.getIdToken()).
                           opts.signal  an AbortSignal: the screen's Cancel aborts the request in flight ({ok:false, code:'cancelled'}). A request with no answer after 12 s (QCV1_PIN_MS; opts.timeoutMs in tests) answers {ok:false, code:'timeout'}.
     qcv1PinAdmin.set(employeeId, pin) / .reset(employeeId) / .status() / .people()   the PINs screen's calls (people = the by-name list; the QC manager cannot read `employees`); the server decides who may (qcfCanManagePin is checked first to save a trip).
     qcv1PinNeeded(u)   true when a save under this login needs a stamp and the switch is on (a screen asks for the PIN only then).
     qcv1ForgetPins()   nothing is cached any more, so it has nothing to drop; kept so a screen can call it before each qcv1GetPin (and on sign-out) without change.
   The PIN is never logged, never stored (no localStorage, no cache entry, no error text), and the object askPin returned is blanked after the call.
   Lock-out, wrong PIN, no PIN set, expired sign-in and "too many tries" come back as plain sentences in `error` with a `code`. */

const QCV1_PIN_FN='/.netlify/functions/qc-pin';
const QCV1_PIN_MS=12000;   // review 7, C1: a request that never answers is given up after this (the save is freed, nothing is kept)

// Review lead 4: the fallback expiry of a stamp is judged on the server-synced time when the switch is on (js/qc-v1-write.js qcv1Now), not on a PC clock that may be minutes out.
function _qcv1PinNow(o){if(typeof o.now==='number'&&isFinite(o.now))return o.now;const w=typeof qcv1Now==='function'?qcv1Now(_qcv1PinStation()):null;return w===null||w===undefined?Date.now():w;}
function _qcv1PinStation(){try{return typeof session!=='undefined'&&session&&session.u?String(session.u):'';}catch(e){return'';}}
function qcv1PinNeeded(u){
  const w=u===undefined?_qcv1PinStation():u;
  return typeof qcv1On==='function'&&qcv1On(w)&&typeof qcfStampRequired==='function'&&qcfStampRequired(w)===true;
}
// The keypad a screen registers ONCE (qcv1SetKeypad(fn); fn = the same async ({employeeId?, station, reason?}) -> {employeeId, pin} | null as opts.askPin). A writer called without opts.pin on a login that needs one
// (bstockAssign, see js/production.js) asks through qcv1GetPin, which uses it when no opts.askPin is given. Nothing is kept but the function.
let _qcv1Keypad=null;
function qcv1SetKeypad(fn){_qcv1Keypad=typeof fn==='function'?fn:null;}
function qcv1KeypadReady(){return typeof _qcv1Keypad==='function';}
function qcv1ForgetPins(){}   // no stamp or PIN is kept between saves (finding 6); see the header

// The one transport. body has no PIN logging anywhere: the request text lives in this function only. -> {ok:true, data} | {ok:false, code, error, status}
async function _qcv1PinPost(action,fields,o){
  const fail=function(code,error,status){return{ok:false,code:code,error:error,status:status||0};};
  let token='';
  try{token=typeof o.idToken==='string'?o.idToken:(typeof auth!=='undefined'&&auth&&auth.currentUser?await auth.currentUser.getIdToken():'');}catch(e){token='';}
  if(!token)return fail('signin','Sign in again and retry.',401);
  const f=typeof o.fetch==='function'?o.fetch:(typeof fetch==='function'?fetch:null);
  if(!f)return fail('network','This device cannot reach the server.');
  let r,j={},timer=0,why='';
  const ac=typeof AbortController==='function'?new AbortController():null,sig=o.signal&&typeof o.signal==='object'?o.signal:null;
  // the request, a time limit, and the screen's Cancel (opts.signal): whichever comes first. A fetch that ignores the abort is still let go of.
  const stop=new Promise(function(res){
    timer=setTimeout(function(){why='timeout';res();try{if(ac)ac.abort();}catch(e){}},typeof o.timeoutMs==='number'&&o.timeoutMs>0?o.timeoutMs:QCV1_PIN_MS);
    const cancel=function(){why='cancelled';res();try{if(ac)ac.abort();}catch(e){}};
    if(sig){if(sig.aborted)cancel();else if(typeof sig.addEventListener==='function')sig.addEventListener('abort',cancel,{once:true});}
  });
  const req=(async function(){
    let text=JSON.stringify(Object.assign({action:action,idToken:token},fields));
    try{
      r=await f(QCV1_PIN_FN,{method:'POST',headers:{'Content-Type':'application/json'},body:text,signal:ac?ac.signal:undefined});
    }finally{text='';}
    try{j=await r.json();}catch(e){j={};}
  })().then(function(){return'';},function(){return'network';});
  let first=await Promise.race([req,stop.then(function(){return why;})]);
  clearTimeout(timer);
  if(why)first=why;
  if(first==='timeout')return fail('timeout','The server did not answer in time. Nothing was saved. Try again.');
  if(first==='cancelled')return fail('cancelled','The PIN was not entered.');
  if(first==='network')return fail('network','No connection. Nothing was checked.');
  if(r.ok&&j&&j.ok===true)return{ok:true,data:j,status:r.status};
  const st=r.status||0,code=j&&typeof j.code==='string'?j.code:'';
  if(code==='locked'||st===423){
    const end=typeof j.lockedUntil==='number'?j.lockedUntil:typeof j.until==='number'?j.until:null;   // a timed lock: when it ends (ms epoch); null = only a manager opens it
    const f=fail('locked',end!==null?'Too many wrong PINs. This PIN is locked for 15 minutes. Wait, or ask the QC manager to reset it.':'This PIN is locked after too many wrong tries. Ask the QC manager to reset it.',st);
    if(end!==null)f.lockedUntil=end;
    return f;
  }
  if(code==='wrong'){
    const n=typeof j.triesLeft==='number'&&isFinite(j.triesLeft)&&Math.floor(j.triesLeft)===j.triesLeft&&j.triesLeft>=0?j.triesLeft:null;   // tries left before the lock (an older server sends none)
    const f=fail('wrong',n===null?'Wrong PIN. Try again.':'Wrong PIN. '+n+(n===1?' try':' tries')+' left before it locks.',st);
    if(n!==null)f.triesLeft=n;
    return f;
  }
  if(code==='no_pin'||st===409)return fail('no_pin','No PIN is set for this person yet. Ask the QC manager.',st);
  if(st===429)return fail('throttled','Too many tries in a minute. Wait a minute, then try again.',st);
  if(st===401)return fail('signin','Sign in again and retry.',st);
  if(st===403)return fail('forbidden',typeof j.error==='string'&&j.error?j.error:'Not allowed.',st);
  return fail('failed',typeof j.error==='string'&&j.error?j.error:'The PIN check failed. Try again.',st);
}

async function qcv1GetPin(opts){
  const o=opts!==null&&typeof opts==='object'?opts:{},fail=function(code,error){return{ok:false,code:code,error:error};};
  const station=_qcv1PinStation();
  if(!station)return fail('signin','Sign in first.');
  {const cr=typeof qcv1ClockReady==='function'?qcv1ClockReady(station):null;if(cr)await cr;}
  const ask=typeof o.askPin==='function'?o.askPin:_qcv1Keypad;
  if(typeof ask!=='function')return fail('invalid','The PIN keypad is not connected.');
  let ans=null;
  try{ans=await ask({employeeId:typeof o.employeeId==='string'?o.employeeId:'',station:station,reason:o.reason||''});}catch(e){return fail('cancelled','The PIN was not entered.');}
  if(!ans||typeof ans!=='object')return fail('cancelled','The PIN was not entered.');
  const now=_qcv1PinNow(o);   // the keypad may have been open for minutes: the fallback expiry uses the time NOW
  const emp=typeof ans.employeeId==='string'?ans.employeeId:(typeof o.employeeId==='string'?o.employeeId:'');
  let pin=typeof ans.pin==='string'?ans.pin:'';
  ans.pin='';
  try{
    if(!emp)return fail('invalid','Choose who is checking.');
    if(!qcfPinFormatOk(pin))return fail('invalid','A PIN is 4 to 6 digits.');
    const r=await _qcv1PinPost('verify',{employeeId:emp,pin:pin},o);
    pin='';
    if(!r.ok)return r;
    const stamp=r.data.stamp;
    if(typeof stamp!=='string'||!stamp)return fail('failed','The PIN check did not return a stamp. Try again.');
    const exp=typeof r.data.expiresAt==='number'?r.data.expiresAt:now+300000;
    return{ok:true,pin:{employeeId:emp,stamp:stamp},expiresAt:exp};
  }finally{pin='';}
}

// The PINs screen's calls (a manager). Each checks the caller's role and the PIN format first, then asks the server, which decides again.
const qcv1PinAdmin={
  async set(employeeId,pin,opts){
    const o=opts||{},u=_qcv1PinStation();
    if(!qcfCanManagePin(u,employeeId))return{ok:false,code:'forbidden',error:'Only the QC manager, or the Operations Manager or an owner, sets a PIN; the QC manager\'s own PIN only the Operations Manager or an owner.'};
    if(!qcfPinFormatOk(pin))return{ok:false,code:'invalid',error:'A PIN is 4 to 6 digits.'};
    if(qcfPinObvious(pin))return{ok:false,code:'invalid',error:QCF_PIN_OBVIOUS_MESSAGE};
    const r=await _qcv1PinPost('set',{employeeId:employeeId,pin:pin},o);
    return r.ok?{ok:true}:r;
  },
  async reset(employeeId,opts){
    const o=opts||{},u=_qcv1PinStation();
    if(!qcfCanManagePin(u,employeeId))return{ok:false,code:'forbidden',error:'Only the QC manager, or the Operations Manager or an owner, resets a PIN; the QC manager\'s own PIN only the Operations Manager or an owner.'};
    const r=await _qcv1PinPost('reset',{employeeId:employeeId},o);
    return r.ok?{ok:true}:r;
  },
  async status(opts){
    const o=opts||{},u=_qcv1PinStation();
    if(!qcfCanReset(u))return{ok:false,code:'forbidden',error:'Only a manager sees the PIN list.'};
    const r=await _qcv1PinPost('status',{},o);
    return r.ok?{ok:true,people:Array.isArray(r.data.people)?r.data.people:[]}:r;
  },
  // The by-name list: [{employeeId, displayName, role, station}], roster people only (server action `people`). Feed it to qcv1PinPeople.
  async people(opts){
    const o=opts||{},u=_qcv1PinStation();
    if(!qcfCanReset(u))return{ok:false,code:'forbidden',error:'Only a manager sees the PIN list.'};
    const r=await _qcv1PinPost('people',{},o);
    return r.ok?{ok:true,people:qcv1PinPeople(r.data.people)}:r;
  }
};

/* qcv1PinPeople(rows): the PINs setup screen's list, picked BY NAME so nobody types an employee id. Pure.
   Input: the rows of the server's `people` action: [{employeeId, displayName, role, station}] (the QC manager cannot read the private `employees` collection,
   so the screen never reads it). Output: [{name, role, station, employeeId}] sorted by name (then id), one row per id, ids that fit the PIN id format only
   (3-40 letters, digits, - or _). Nothing else is copied from a row. */
function qcv1PinPeople(rows){
  const out=[],seen={},idRe=/^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/,str=function(x){return typeof x==='string'?x.trim():'';};
  (Array.isArray(rows)?rows:[]).forEach(function(e){
    if(!e||typeof e!=='object')return;
    const id=str(e.employeeId),name=str(e.displayName);
    if(!name||!idRe.test(id)||seen[id])return;
    seen[id]=1;
    out.push({name:name,role:str(e.role),station:str(e.station),employeeId:id});
  });
  out.sort(function(a,b){return a.name.toLowerCase()<b.name.toLowerCase()?-1:a.name.toLowerCase()>b.name.toLowerCase()?1:(a.employeeId<b.employeeId?-1:1);});
  return out;
}

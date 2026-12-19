/* Project Denim v2 phase 5 (Dec 2026): cost items, cost proposals and Babar's approval, js/pdv2-costs.js, over the Stage 2 harness.
   Held: the proposal form (item, bounds, effective day not before this month, reason), the decision patch (reject needs a comment), the state machine (pending -> approved | rejected | withdrawn, decided is final,
   only the partner decides, only the proposer withdraws), versions (version 1 = the settings as they are; only APPROVED proposals add one; pending / rejected / withdrawn never), resolution at a date (the day
   before, the day itself, after, two versions, a late decision applies from its month, never a closed one), the statement: no approved proposal = the old numbers to the rupee; an approved one moves only
   units on or after its day, and a past month is untouched; the Costs tab (owner sees Propose, Mustafa read-only, Babar's sheet gated), the writes (one batch: proposal + proposed event; decision + event),
   a denied write = the rules banner, and the rules text (append-only, the partner stub, events create-only).
   NOT proved: real Firestore, the rules in the emulator (tests/rules-emulator-denim.js, by hand), the Babar login (Phase 6), real screens. */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite,ROOT}=harness;
const P=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/pdv2-costs.js'),RULES=read('firestore.rules');
const J=JSON.stringify;
const MU={u:'mustafa',name:'Mustafa',role:'manager'};
const sold=(n,qty,day)=>({orderId:String(n),orderNumber:String(n),cn:'CN'+n,bucket:'delivered',babarQty:qty,total:4200*qty,codes:[],mixed:false,day,pxDay:day,
  items:[{title:'Classic Straight Leg | Raw Black',size:'30',qty,price:4200,sku:'GD017-30',refunded:0}],pay:{cod:4200*qty,c1:'C'+n,d1:day,settle:true,fee:0,tax:0}});
// a decided time inside a PKT day: noon
const at=day=>Date.parse(day+'T12:00:00+05:00');
const prop=(id,key,amt,eff,status,decided)=>({_id:id,key,proposedAmount:amt,fromAmount:0,effectiveFrom:eff,reason:'r',proposedBy:'afnan',at:1,status,decidedBy:status==='pending'?undefined:'babar',decidedAt:decided?at(decided):undefined});
function rulesBlock(name){const i=RULES.indexOf('match /'+name+'/'),j=RULES.indexOf('// END '+name,i);return RULES.slice(i,j);}
const quiet=f=>f.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');

async function checks(){
  const s=suite('project-denim-costs');
  const E=P._mkEnv({view:'costs'});E.a.ctx.requestAnimationFrame=null;
  const R=c=>E.R(c);
  const call=(fn,...a)=>{E.a.ctx.__a=a;const r=R(fn+'(...__a)');return r===undefined?null:JSON.parse(J(r));};
  const BASE=JSON.parse(J(R('PD_STMT_DEFAULTS')));

  s.section('proposal form');
  const b=(f,fromA)=>call('pdv2csBuild',Object.assign({key:'trims',amount:'46',effectiveFrom:'2026-12-15',reason:'Zip price up'},f),'afnan','Afnan',1000,'2026-12-10',fromA===undefined?56.5:fromA);
  const g=b({});
  s.ok('a good form builds exactly the rules\' nine fields, pending, with the amount now in force',g.ok&&J(Object.keys(g.doc).sort())===J(['key','proposedAmount','fromAmount','effectiveFrom','reason','proposedBy','proposedByName','at','status'].sort())&&g.doc.status==='pending'&&g.doc.fromAmount===56.5&&g.doc.proposedAmount===46);
  s.ok('item must be one of the eight statement constants',!b({key:'rent'}).ok&&!b({key:''}).ok&&['manufacturing','trims','rto','marketing','polybag','taxCod','taxOnline','babarPct'].every(k=>b({key:k,amount:'1'}).ok));
  s.ok('amount: bounds per item (tax and share 0..100, manufacturing <= 100000, others <= 10000), two decimals, no text',!b({key:'taxCod',amount:'101'}).ok&&b({key:'taxCod',amount:'100'}).ok&&!b({amount:'10001'}).ok&&b({amount:'10000'}).ok&&!b({amount:'1.234'}).ok&&!b({amount:'abc'}).ok&&!b({amount:'-1'}).ok&&b({amount:'0'}).ok);
  s.ok('effective day: this month start is allowed, the day before is not (closed month), bad dates are not',b({effectiveFrom:'2026-12-01'}).ok&&!b({effectiveFrom:'2026-11-30'}).ok&&!b({effectiveFrom:'2026-02-30'}).ok&&!b({effectiveFrom:''}).ok);
  s.ok('reason: 3 to 500 characters',!b({reason:'ab'}).ok&&!b({reason:'x'.repeat(501)}).ok&&b({reason:'abc'}).ok);
  s.ok('an unreadable current amount is refused',!b({},NaN).ok);

  s.section('decision and state machine');
  const dp=(st,c)=>call('pdv2csDecisionPatch',st,c,'babar',77);
  s.ok('approve: exactly the four decision keys, comment optional',J(Object.keys(dp('approved','').patch))===J(['status','decidedBy','decidedAt','decisionComment'])&&dp('approved','').ok);
  s.ok('reject needs a comment of 3+ characters; withdraw does not',!dp('rejected','').ok&&!dp('rejected','no').ok&&dp('rejected','too high').ok&&dp('withdrawn','').ok);
  s.ok('unknown status and a 501-character comment are refused',!dp('pending','').ok&&!dp('approved','x'.repeat(501)).ok);
  const mv=(f,t,r,p)=>call('pdv2csMove',f,t,r,p).ok;
  s.ok('pending -> approved / rejected only by the partner',mv('pending','approved','partner',false)&&mv('pending','rejected','partner',false)&&!mv('pending','approved','owner',true)&&!mv('pending','rejected','owner',true));
  s.ok('pending -> withdrawn only by the owner who proposed it',mv('pending','withdrawn','owner',true)&&!mv('pending','withdrawn','owner',false)&&!mv('pending','withdrawn','partner',false));
  s.ok('a decided proposal is final: no move out of approved / rejected / withdrawn, by anyone',['approved','rejected','withdrawn'].every(f=>['approved','rejected','withdrawn','pending'].every(t=>!mv(f,t,'partner',true)&&!mv(f,t,'owner',true))));

  s.section('versions and resolution at a date');
  const vs=(p)=>{E.a.ctx.__b=BASE;E.a.ctx.__p=p;return JSON.parse(J(R('pdv2csVersions(__b,__p)')));};
  const at_=(day,p)=>{E.a.ctx.__b=BASE;E.a.ctx.__p=p;return JSON.parse(J(R('pdv2csSetAt('+J(day)+',__b,__p)')));};
  s.ok('version 1 of every item is the settings as they are (the base set)',['manufacturing','trims','rto','marketing','polybag','taxCod','taxOnline','babarPct'].every(k=>{const v=vs([])[k];return v.length===1&&v[0].v===1&&v[0].amount===BASE[k]&&v[0].from==='';}));
  const A=prop('a','trims',46,'2026-12-15','approved','2026-12-10');
  s.ok('a day before the effective day: the old value; ON the day: the new one; after: the new one',at_('2026-12-14',[A]).trims===56.5&&at_('2026-12-15',[A]).trims===46&&at_('2026-12-31',[A]).trims===46);
  s.ok('other items are untouched by a trims version',at_('2026-12-20',[A]).manufacturing===1500&&at_('2026-12-20',[A]).marketing===300);
  s.ok('pending, rejected and withdrawn proposals never change anything',['pending','rejected','withdrawn'].every(st=>at_('2027-06-01',[prop('x','trims',1,'2026-12-01',st,'2026-12-01')]).trims===56.5));
  const B2=prop('b','trims',50,'2026-12-20','approved','2026-12-12');
  s.ok('two versions: each applies from its own day (v2 from 15 Dec, v3 from 20 Dec), in order whatever the array order',at_('2026-12-17',[B2,A]).trims===46&&at_('2026-12-20',[B2,A]).trims===50&&vs([B2,A]).trims.map(v=>v.v+':'+v.amount).join()==='1:56.5,2:46,3:50');
  const late=prop('c','marketing',400,'2026-12-05','approved','2026-12-18');
  s.ok('decided late but in the same month: it applies from its own effective day (an open month recomputes live); November stays',call('pdv2csAppliedFrom',late)==='2026-12-05'&&at_('2026-11-30',[late]).marketing===300&&at_('2026-12-04',[late]).marketing===300&&at_('2026-12-05',[late]).marketing===400);
  const crossed=prop('d','marketing',400,'2026-11-20','approved','2026-12-03');
  s.ok('effective in November but decided in December: applies from 1 December, November stays as it was',call('pdv2csAppliedFrom',crossed)==='2026-12-01'&&at_('2026-11-25',[crossed]).marketing===300);
  s.ok('an out-of-bounds approved amount (tampered) is ignored, not applied',at_('2026-12-20',[prop('e','taxCod',500,'2026-12-01','approved','2026-12-01')]).taxCod===4);
  s.ok('same-day versions: the one decided later wins',at_('2026-12-20',[prop('f','trims',10,'2026-12-15','approved','2026-12-10'),prop('g','trims',20,'2026-12-15','approved','2026-12-11')]).trims===20);

  s.section('statements');
  E.a.ctx.__pc=[sold(1,1,'2026-12-10'),sold(2,1,'2026-12-20'),sold(3,1,'2026-11-20')];
  const tot=(month,setAtExpr)=>JSON.parse(J(R('pdStmtBuild({parcels:__pc,month:'+J(month)+',raw:null'+(setAtExpr?',setAt:'+setAtExpr:'')+'}).totals')));
  const old=tot('2026-12'),oldN=tot('2026-11');
  s.ok('golden: no approved proposal = the old numbers to the rupee (2 units, 2 x 2,346)',old.qty===2&&old.receives===4692&&oldN.receives===2346);
  s.ok('setAt returning the base set changes nothing',J(tot('2026-12','()=>pdStmtSettings(null).v'))===J(old));
  E.a.ctx.__A=A;E.a.ctx.__cut=prop('h','trims',156.5,'2026-12-15','approved','2026-12-10');
  const fn='(d=>pdv2csSetAt(d,pdStmtSettings(null).v,[__cut]))';
  const nw=tot('2026-12',fn);
  s.ok('trims +100 from 15 Dec: only the 20 Dec unit moves (pool 100 lower, Babar 40 lower); the 10 Dec unit does not',nw.qty===2&&old.receives-nw.receives===40&&old.pool-nw.pool===100);
  s.ok('a closed month is untouched: the November unit is the same',J(tot('2026-11',fn))===J(oldN));
  s.ok('pdStmtBuild uses the loaded approved proposals by itself (no call-site change)',(()=>{E.a.ctx.__loaded=[Object.assign({},R('__cut'))];R('_pdv2cs.props={state:"ok",rows:__loaded,err:"",denied:false}');const t=tot('2026-12');R('_pdv2cs.props={state:"idle",rows:[],err:"",denied:false}');return t.receives===nw.receives&&tot('2026-12').receives===old.receives;})());

  s.section('the Costs tab');
  const mkW=(extra)=>{const w={batches:[]};const g=Object.assign({doc:(d,...p)=>({path:p.join('/'),kind:'doc'}),writeBatch:()=>{const ops=[];return{set(r,d){ops.push(['set',r.path,d]);},update(r,d){ops.push(['update',r.path,d]);},commit:async()=>{w.batches.push(ops);}};}},extra||{});return{w,g};};
  const seed={'project_denim_cost_proposals/1000000000001-aaaa':{key:'trims',proposedAmount:46,fromAmount:56.5,effectiveFrom:'2026-12-15',reason:'Zip price up',proposedBy:'afnan',proposedByName:'Afnan',at:1,status:'pending'}};
  {const {w,g}=mkW();const E1=P._mkEnv({view:'costs',globals:g,store:Object.assign(P._fixture(),seed)});E1.a.ctx.requestAnimationFrame=null;await E1.page();await E1.wait();
    const t=E1.text();
    s.ok('cost items list the eight constants at their starting values, "starting value", and Pending on trims',/Manufacturing, per unit/.test(t)&&/starting value/.test(t)&&E1.dom.byClass(E1.dom.main,'pdv2-chip').some(n=>n.textContent==='Pending'));
    s.ok('the pending proposal shows from -> to, its reason, and "Waiting for Babar"',/Rs 56\.5 → Rs 46 · from/.test(t)&&/Zip price up/.test(t)&&/Waiting for Babar/.test(t));
    s.ok('the owner has Propose change and Withdraw, and no Approve / Reject',!!E1.btn('Propose change')&&!!E1.btn('Withdraw')&&!E1.btn('Review and decide'));
    s.ok('the return rate card says it is computed and the statement still uses the cost item',/Return rate \(computed\)/.test(t)&&/statement's RTO line still uses the cost item/.test(t));
    s.ok('a pending proposal does not change the item in force (still 56.5)',E1.R('pdv2csNow("trims","2026-12-20")')===56.5);
    const r=await E1.R('pdv2csPropose({key:"marketing",amount:"350",effectiveFrom:"'+E1.R('pdPktDay()')+'",reason:"Ad costs up"})');
    s.ok('propose: ONE batch with the proposal (pending) and a "proposed" event, nothing else',r.ok&&w.batches.length===1&&w.batches[0].length===2&&/^project_denim_cost_proposals\/\d{13}-[a-z0-9]{4}$/.test(w.batches[0][0][1])&&w.batches[0][0][2].status==='pending'&&/\/events\/\d{13}-[a-z0-9]{4}$/.test(w.batches[0][1][1])&&w.batches[0][1][2].type==='proposed');
    s.ok('propose: the proposal is listed as pending, and still moves no number',E1.R('_pdv2cs.props.rows[0].status')==='pending'&&E1.R('pdv2csNow("marketing",pdPktDay())')===300);
    s.ok('propose: a month already closed is refused, nothing written',!(await E1.R('pdv2csPropose({key:"marketing",amount:"350",effectiveFrom:"2020-01-01",reason:"old"})')).ok&&w.batches.length===1);
    const ap=await E1.R('pdv2csDecide("1000000000001-aaaa","approved","")');
    s.ok('the owner cannot approve (only Babar can): refused, nothing written',!ap.ok&&ap.code==='forbidden'&&w.batches.length===1);
    s.ok('Babar\'s sheet does not open for an owner',(()=>{E1.R('pdv2csDecideSheet("1000000000001-aaaa")');return!E1.a.ctx.document.body.children.some(n=>/pdv2-sheet/.test(n.className||''));})());
    const wd=await E1.R('pdv2csDecide("1000000000001-aaaa","withdrawn","not needed")');
    s.ok('withdraw (the proposer): ONE batch = decision fields only + a "withdrawn" event; the row is withdrawn',wd.ok&&w.batches.length===2&&J(Object.keys(w.batches[1][0][2]))===J(['status','decidedBy','decidedAt','decisionComment'])&&w.batches[1][1][2].type==='withdrawn'&&E1.R('_pdv2cs.props.rows.filter(r=>r._id==="1000000000001-aaaa")[0].status')==='withdrawn');
    s.ok('a withdrawn proposal is final: a second move is refused',!(await E1.R('pdv2csDecide("1000000000001-aaaa","withdrawn","")')).ok&&w.batches.length===2);}
  {const {w,g}=mkW();const E2=P._mkEnv({view:'costs',globals:g,store:Object.assign(P._fixture(),seed)});E2.a.ctx.requestAnimationFrame=null;await E2.page();await E2.wait();
    E2.R('pdv2csCanDecide=()=>true;pdv2csCanPropose=()=>false'); // what the Babar login is (pdv2rlCan costDecide: tests/project-denim-roles.test.js); a test-only override so the fixture's raw loader keeps working
    s.ok('as the partner the Review button shows and Propose / Withdraw do not',(()=>{E2.a.ctx.pdSetView('payments');E2.a.ctx.pdSetView('costs');return!!E2.btn('Review and decide')&&!E2.btn('Propose change')&&!E2.btn('Withdraw');})());
    const rj=await E2.R('pdv2csDecide("1000000000001-aaaa","rejected","")');
    s.ok('reject without a comment is refused',!rj.ok&&rj.code==='invalid'&&w.batches.length===0);
    const ap=await E2.R('pdv2csDecide("1000000000001-aaaa","approved","ok")');
    s.ok('approve: ONE batch, decision fields + an "approved" event; nothing else on the proposal',ap.ok&&w.batches.length===1&&J(Object.keys(w.batches[0][0][2]))===J(['status','decidedBy','decidedAt','decisionComment'])&&w.batches[0][1][2].type==='approved');
    s.ok('after approval the version applies: trims 46 from its day, version 2, and the earned memo is rebuilt',E2.R('pdv2csNow("trims","2099-01-01")')===46&&E2.R('pdv2csVersions(pdStmtSettings(null).v,_pdv2cs.props.rows).trims.length')===2&&E2.R('pdv2csSig()')!=='');
    s.ok('a decided proposal cannot be decided again',!(await E2.R('pdv2csDecide("1000000000001-aaaa","rejected","changed my mind")')).ok);}
  {const E3=P._mkEnv({view:'costs',session:MU,store:Object.assign(P._fixture(),seed)});E3.a.ctx.requestAnimationFrame=null;await E3.page();await E3.wait();
    s.ok('Mustafa reads the Costs tab with no Propose, no Withdraw, no Review',!E3.btn('Propose change')&&!E3.btn('Withdraw')&&!E3.btn('Review and decide')&&/Read-only for you/.test(E3.text()));}
  {const E4=P._mkEnv({view:'costs',fail:{project_denim_cost_proposals:true}});E4.a.ctx.requestAnimationFrame=null;await E4.page();await E4.wait();
    s.ok('unreadable proposals (rules not published): the calm banner, cost items still show the starting values, no loop',/This needs the Firestore rules update \(owner publishes from the Console\)/.test(E4.text())&&/Cost items in force today/.test(E4.text())&&E4.log.reads.project_denim_cost_proposals<=3);}
  {const {g}=mkW({writeBatch:()=>({set(){},update(){},commit:async()=>{const e=new Error('denied');e.code='permission-denied';throw e;}})});const E5=P._mkEnv({view:'costs',globals:g});E5.a.ctx.requestAnimationFrame=null;await E5.page();await E5.wait();
    const r=await E5.R('pdv2csPropose({key:"marketing",amount:"350",effectiveFrom:"'+E5.R('pdPktDay()')+'",reason:"Ad costs up"})');
    s.ok('a denied write: not ok, the rules message, nothing listed as saved, busy released',!r.ok&&r.code==='denied'&&/This needs the Firestore rules update/.test(r.problems[0])&&E5.R('_pdv2cs.props.rows.length')===0&&E5.R('_pdv2cs.busy')===false);}
  {const {w,g}=mkW({navigator:{onLine:false}});const E6=P._mkEnv({view:'costs',globals:g});await E6.page();await E6.wait();
    const r=await E6.R('pdv2csPropose({key:"marketing",amount:"350",effectiveFrom:"'+E6.R('pdPktDay()')+'",reason:"Ad costs up"})');
    s.ok('offline: refused, nothing written',!r.ok&&r.code==='offline'&&w.batches.length===0);}

  s.section('rules text (project_denim_cost_proposals)');
  const pb=rulesBlock('project_denim_cost_proposals');
  const listIn=(blk,key,n)=>{const re=new RegExp(key+'\\.hasOnly\\((\\[[^\\]]*\\])\\)','g');let m,k=0;while((m=re.exec(blk))){if(k++===(n||0))return m[1].replace(/'/g,'"');}return'';};
  s.ok('create keys == PDV2CS_FIELDS; event keys == PDV2CS_EVENT_FIELDS',listIn(pb,'keys\\(\\)',0)===J(R('PDV2CS_FIELDS'))&&listIn(pb,'keys\\(\\)',1)===J(R('PDV2CS_EVENT_FIELDS')));
  s.ok('update moves only the decision keys, only from pending (== PDV2CS_DECISION_KEYS)',listIn(pb,'affectedKeys\\(\\)')===J(R('PDV2CS_DECISION_KEYS'))&&/allow update: if resource\.data\.status == 'pending'/.test(pb));
  s.ok('the partner decides approved / rejected (a reject needs a comment); an owner can only withdraw his own',/isDenimPartner\(\) && request\.resource\.data\.status in \['approved','rejected'\]/.test(pb)&&/isDenimOwner\(\) && denimBy\(resource\.data\.proposedBy\) && request\.resource\.data\.status == 'withdrawn'/.test(pb)&&/decisionComment\.size\(\) >= 3/.test(pb));
  s.ok('create is owner-only and always pending; no delete; event update / delete denied',/allow create: if isDenimOwner\(\)/.test(pb)&&/status == 'pending'/.test(pb)&&/allow delete: if false/.test(pb)&&/allow update, delete: if false/.test(pb));
  s.ok('every stored "who" is bound to the caller (proposedBy, decidedBy, event by)',/denimBy\(request\.resource\.data\.proposedBy\)/.test(pb)&&/denimBy\(request\.resource\.data\.decidedBy\)/.test(pb)&&/denimBy\(request\.resource\.data\.by\)/.test(pb));
  s.ok('the event type and the actor role agree, and the parent must exist after the batch',/type in \['proposed','withdrawn'\] \? isDenimOwner\(\)/.test(pb)&&/existsAfter\(/.test(pb));
  s.ok('amount bounds in the rules == PD_STMT_BOUNDS (tax/share 100, manufacturing 100000, rest 10000)',(()=>{const bd=JSON.parse(J(R('PD_STMT_BOUNDS')));return Object.keys(bd).every(k=>bd[k][0]===0&&bd[k][1]===(['taxCod','taxOnline','babarPct'].indexOf(k)>-1?100:k==='manufacturing'?100000:10000));})()&&/\? 100 : \(k == 'manufacturing' \? 100000 : 10000\)/.test(RULES));
  s.ok('project_denim_settings/main stays as it was: still the single seed document (no rule of this phase touches it)',/match \/project_denim_settings\/\{sid\}/.test(RULES)&&!/project_denim_settings/.test(pb));

  s.section('source rules (js/pdv2-costs.js)');
  const q=quiet(SRC);
  s.ok('no innerHTML / dialogs / document.write',!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\b(alert|confirm|prompt)\(/.test(q));
  s.ok('every top-level name is prefixed pdv2cs / _pdv2cs / PDV2CS',(SRC.match(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(l=>/\s(pdv2cs|_pdv2cs|PDV2CS)/.test(l)));
  s.ok('writes only through writeBatch, only under project_denim_cost_proposals, never deleteDoc, never the settings document',/writeBatch\(db\)/.test(q)&&!/deleteDoc|setDoc\(|addDoc\(|runTransaction/.test(q)&&!/PD_STMT_COLLECTION|project_denim_settings/.test(q)&&(q.match(/wb\.(set|update)\(/g)||[]).length===4);
  s.ok('the statement code keeps one settings path: pdStmtBuild only asks pdv2csStmtSetAt, and pdSaveStmtSettings is unchanged',/typeof pdv2csStmtSetAt==='function'\?pdv2csStmtSetAt\(set0\):null/.test(read('js/project-denim.js')));
  s.ok('script tag and precache',/pdv2-ledger\.js[^>]*><\/script>\s*<script src="\/js\/pdv2-costs\.js[^>]*><\/script>(?:\s*<script src="\/js\/pdv2-[a-z]+\.js[^>]*><\/script>)*\s*<script src="\/js\/project-denim\.js/.test(read('index.html'))&&/'\/js\/pdv2-costs\.js'/.test(read('sw.js')));
  return s;
}
module.exports=async function(){return checks();};

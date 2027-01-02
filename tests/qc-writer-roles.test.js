/* QC writer roles (24 Dec 2026): the four classic Packing / B-Stock writers in js/production.js (packRecord, bookTransfer, bstockAssign,
   bstockTransferCarton) refuse every account that is not an owner, a manager, the packing role or a QC Department recorder. This is the client
   side of the rules tightening drafted for bstock_items, bstock_cartons and stock_transfers (the rules draft allows isQcOps() || isManager(), the
   same six people: afnan, ammar, mustafa, arfat, faizan, haris).

   What this drives (the REAL files): every account of USER_DEFS (js/auth.js; the QA login `claude` is tested apart, it is refused by the View-only guard first) through each writer, with a PO id that does not exist, so an account
   that gets PAST the role guard reaches "PO not found" and one that does not gets the role toast; no database call is made either way (the stand-in
   throws on any read or write). It also pins the six people to what the screens already draw (the Box / Transfer buttons use isPacking ||
   owner/manager) so a screen and its writer cannot drift apart, and holds Arfat's access exactly as before. What it does NOT prove: the Firestore
   rules (a draft only, see docs), a real browser. Each "break" mutates production.js and requires its named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const ALLOWED=['afnan','ammar','mustafa','arfat','faizan','haris'];
const WRITERS=[['packRecord','"nope"'],['bookTransfer','"nope"'],['bstockAssign','"nope","M"'],['bstockTransferCarton','"nope"']];

function load(session,mut,extra){
  const toasts=[],dbCalls=[];
  const boom=n=>function(){dbCalls.push(n);throw new Error('no database call expected: '+n);};
  const a=harness.loadApp({files:[],session:session,globals:{currentPage:'qc-dept',allPOs:[],localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    confirm:()=>false,showToast:(m,e)=>{toasts.push({m:String(m),e:!!e});},
    getDocs:boom('getDocs'),getDoc:boom('getDoc'),setDoc:boom('setDoc'),updateDoc:boom('updateDoc'),runTransaction:boom('runTransaction'),writeBatch:boom('writeBatch'),...(extra||{})}});
  ['js/auth.js','js/ph-core.js','js/ph-data.js','js/qc-flow.js','js/qc-dept.js','js/production.js'].forEach(f=>{
    let src=read(f);
    ((mut||{})[f]||[]).forEach(([x,y])=>{if(src.indexOf(x)<0)throw new Error('break target missing in '+f+': '+x.slice(0,60));src=src.split(x).join(y);});
    vm.runInContext(src,a.ctx,{filename:f});
  });
  a.run('session='+J(session));
  return{a,toasts,dbCalls};
}
async function outcome(session,fn,args,mut,extra){
  const c=load(session,mut,extra);
  let threw='';
  try{await c.a.run('window.'+fn+'('+args+')');}catch(e){threw=String(e&&e.message||e);}
  const last=c.toasts[c.toasts.length-1];
  return{refusedByRole:!!last&&/cannot record this/.test(last.m)&&last.e===true,toast:last?last.m:'',dbCalls:c.dbCalls,threw};
}

module.exports=async function(){
  const s=suite('qc-writer-roles');
  const probe=harness.loadApp({files:['js/auth.js'],globals:{}});
  const defs=JSON.parse(probe.run('JSON.stringify(USER_DEFS.filter(d=>d.u!=="claude").map(d=>({uid:"u-"+d.u,u:d.u,name:d.name,role:d.role,stages:d.stages})))'));

  s.section('every account of USER_DEFS x each of the four writers: only the six may get past the guard');
  s.ok('USER_DEFS lists at least the six and 15 others (the table is the real one)',defs.length>=15&&ALLOWED.every(u=>defs.some(d=>d.u===u)));
  for(const [fn,args] of WRITERS){
    const through=[],refused=[];
    for(const d of defs){
      const r=await outcome(d,fn,args);
      (r.refusedByRole?refused:through).push(d.u);
      if(r.refusedByRole&&r.dbCalls.length)s.ok(fn+' / '+d.u+': refused WITHOUT any database call',false);
    }
    s.eq(fn+': the accounts that get past the role guard',J(through.sort()),J(ALLOWED.slice().sort()));
    s.ok(fn+': every other account of USER_DEFS got the role refusal ('+refused.length+' of them)',refused.length===defs.length-ALLOWED.length);
  }

  s.section('past the guard each allowed account reaches the writer\'s own first check, with no database call');
  for(const u of ALLOWED){
    const d=defs.find(x=>x.u===u);
    const r=await outcome(d,'packRecord','"nope"');
    s.ok(u+': packRecord reaches "PO not found" ('+J(r.toast)+')',/PO not found/.test(r.toast)&&r.dbCalls.length===0&&r.threw==='');
  }
  s.ok('Arfat (manager, no QC Department) is unchanged: every writer gets past the guard',(await Promise.all(WRITERS.map(w=>outcome(defs.find(x=>x.u==='arfat'),w[0],w[1])))).every(r=>!r.refusedByRole));

  s.section('Shahmeer (a sign-up account, not a USER_DEFS row) is a QC Department recorder like Haris');
  {
    const sh={uid:'u-shahmeer',u:'shahmeer',name:'Shahmeer',role:'worker',stages:[]};
    for(const [fn,args] of WRITERS){const r=await outcome(sh,fn,args);s.ok('shahmeer: '+fn+' gets past the role guard, no database call',!r.refusedByRole&&r.dbCalls.length===0&&r.threw==='');}
    const r=await outcome(sh,'packRecord','"nope"');
    s.ok('shahmeer: packRecord reaches "PO not found"',/PO not found/.test(r.toast));
  }

  s.section('signed out, an unknown role and the QA harness');
  {
    const none=await outcome(null,'packRecord','"nope"');
    s.ok('no session at all: refused by role (not a crash)',none.refusedByRole&&none.threw===''&&none.dbCalls.length===0);
    const odd=await outcome({u:'x',role:'owner ',name:'X'},'bookTransfer','"nope"');
    s.ok('role "owner " (a typo) is not an owner: refused',odd.refusedByRole);
    const qa=await outcome({u:'claude',role:'owner',qa:true,name:'Claude (QA)',email:'claude@groovy.op'},'bstockAssign','"nope","M"');
    s.ok('QA harness: still the View-only refusal first (not the role toast)',!qa.refusedByRole&&/View only/.test(qa.toast));
    const hasha=await outcome({u:'constructor',role:'worker',name:'C'},'bstockTransferCarton','"nope"');
    s.ok('a worker called "constructor" is nobody',hasha.refusedByRole);
  }

  s.section('the screens and the writers agree: the Box / Transfer buttons are drawn for isPacking || owner/manager, a subset of the six');
  {
    const src=read('js/production.js');
    s.ok('the carton-out and box buttons are still gated by isPacking() or owner/manager',/const canTransfer=!_qcQaView\(\)&&\(isPacking\(\)\|\|\['owner','manager'\]\.includes\(session\.role\)\)/.test(src)&&/const canAssign=!_qcQaView\(\)&&\(isPacking\(\)\|\|\['owner','manager'\]\.includes\(session\.role\)\)/.test(src));
    // the two station logins (qcteam, packing; 1 Jan 2027) are role packing in USER_DEFS but are refused sign-in and every packing right while their QC flow switch is off (js/auth.js authStationOff): isPacking() is false for them here, so no button is drawn
    const ui=defs.filter(d=>d.role==='owner'||d.role==='manager'||(d.role==='packing'&&probe.run('authStationOff('+J(d.u)+')')!==true)).map(d=>d.u).sort();
    s.ok('both station logins are OFF here (no QC flow switch loaded): authStationOff is true for qcteam and packing, false for faizan',probe.run('authStationOff("qcteam")&&authStationOff("packing")&&!authStationOff("faizan")&&!authStationOff("afnan")')===true);
    s.ok('everyone the screens draw those buttons for is in the allowed six ('+ui.join(',')+')',ui.every(u=>ALLOWED.indexOf(u)>-1));
    s.eq('the only allowed person the buttons do not cover is Haris (a QC Department recorder)',J(ALLOWED.filter(u=>ui.indexOf(u)<0)),J(['haris']));
  }

  s.section('switch ON: the rules (f369dca4) give qcteam NO access to stock_transfers / bstock_items / bstock_cartons; the client refuses it first and never tries');
  {
    const ON={qcv1On:()=>true};
    const dq=defs.find(x=>x.u==='qcteam'),dp=defs.find(x=>x.u==='packing');
    for(const [fn,args] of WRITERS){
      const r=await outcome(dq,fn,args,null,ON);
      if(fn==='packRecord'){s.ok('qcteam (switch on): packRecord (older PO, writes only pos) still gets past the guard, no database call',!r.refusedByRole&&r.dbCalls.length===0&&r.threw==='');continue;}
      s.ok('qcteam (switch on): '+fn+' refused with the plain QC Team message, no database call',r.refusedByRole&&/QC Team login/.test(r.toast)&&r.dbCalls.length===0&&r.threw==='');
      const p=await outcome(dp,fn,args,null,ON);
      s.ok('packing station (switch on): '+fn+' gets past the guard (rules allow create/update), no database call',!p.refusedByRole&&p.dbCalls.length===0&&p.threw==='');
    }
    for(const u of ['faizan','haris','mustafa','afnan','ammar','arfat','shahmeer']){
      const d=defs.find(x=>x.u===u)||{uid:'u-'+u,u,name:u,role:'worker',stages:[]};
      for(const [fn,args] of WRITERS){const r=await outcome(d,fn,args,null,ON);s.ok(u+' (switch on): '+fn+' gets past the guard',!r.refusedByRole&&r.dbCalls.length===0&&r.threw==='');}
    }
    const src=read('js/production.js');
    s.ok('the guard asks the QC role table (qc_station of js/qc-flow.js), no hard-coded name',/qcfHasRole\(session\.u,'qc_station'\)/.test(src)&&!/session\.u==='qcteam'/.test(src));
    const odd=await outcome({uid:'u-x',u:'constructor',name:'X',role:'worker',stages:[]},'bookTransfer','"nope"',null,ON);
    s.ok('an unknown login called "constructor" is not the station (refused by the ordinary text)',odd.refusedByRole&&!/QC Team login/.test(odd.toast));
  }

  s.section('no client code deletes a bstock_items / bstock_cartons / stock_transfers doc (the rules allow delete only for afnan, ammar, mustafa, arfat)');
  {
    const files=fs.readdirSync(path.join(ROOT,'js')).filter(f=>/\.js$/.test(f));
    const bad=[];
    for(const f of files){
      const lines=read('js/'+f).split('\n');
      lines.forEach((ln,i)=>{if(/(bstock_items|bstock_cartons|stock_transfers)/.test(ln)&&/(deleteDoc|\.delete\(|batch\.delete|tx\.delete|\bdel\()/.test(ln))bad.push(f+':'+(i+1));});
    }
    s.eq('no delete call on a line that names one of the three collections',J(bad),'[]');
    const all=files.filter(f=>/(bstock_items|bstock_cartons|stock_transfers)/.test(read('js/'+f)));
    const del=all.filter(f=>/deleteDoc\(|tx\.delete\(|batch\.delete\(|\bb\.delete\(/.test(read('js/'+f)));
    s.eq('files that touch the three collections and also call a Firestore delete: only pos.js (a "pos" doc, not ours)',J(del),J(['pos.js']));
  }

  s.section('breaks: each guard reverted once, a named check must fail');
  {
    const P='js/production.js';
    const guards=[
      ['packRecord guard dropped',"window.packRecord=async function(fbKey){\n  if(_qcQaRefused())return;\n  if(_qcRoleRefused(true))return;\n","window.packRecord=async function(fbKey){\n  if(_qcQaRefused())return;\n",'packRecord','"nope"'],
      ['bookTransfer guard dropped',"window.bookTransfer=async function(fbKey){\n  if(_qcQaRefused())return;\n  if(_qcRoleRefused())return;\n","window.bookTransfer=async function(fbKey){\n  if(_qcQaRefused())return;\n",'bookTransfer','"nope"'],
      ['bstockAssign guard dropped',"  const RES=function(r){return byRes?r:undefined;};\n  if(_qcQaRefused())return RES({ok:false,code:'forbidden',error:'View only — the QA account cannot write.'});\n  if(_qcRoleRefused())return RES({ok:false,code:'forbidden',error:_qcRoleMsg()});\n","  const RES=function(r){return byRes?r:undefined;};\n  if(_qcQaRefused())return RES({ok:false,code:'forbidden',error:'View only — the QA account cannot write.'});\n",'bstockAssign','"nope","M"'],
      ['bstockTransferCarton guard dropped',"  const RES=function(r){return byRes?r:undefined;};\n  if(_qcQaRefused())return RES({ok:false,code:'forbidden',error:'View only — the QA account cannot write.'});\n  if(_qcRoleRefused())return RES({ok:false,code:'forbidden',error:_qcRoleMsg()});\n","  const RES=function(r){return byRes?r:undefined;};\n  if(_qcQaRefused())return RES({ok:false,code:'forbidden',error:'View only — the QA account cannot write.'});\n",'bstockTransferCarton','"nope"']
    ];
    for(const [name,from,to,fn,args] of guards){
      const r=await outcome(defs.find(x=>x.u==='raees'),fn,args,{[P]:[[from,to]]});
      s.ok('break "'+name+'" is caught (Raees gets past it)',!r.refusedByRole);
    }
    const open=async(name,from,to,who,fn,args,expectRefused)=>{
      const r=await outcome(defs.find(x=>x.u===who),fn,args,{[P]:[[from,to]]});
      s.ok('break "'+name+'" is caught ('+who+(expectRefused?' is wrongly refused':' gets past it')+')',r.refusedByRole===expectRefused);
    };
    await open('the guard lets everyone through',"if(_qcStockWriter(posOnly))return false;","return false;",'sami','packRecord','"nope"',false);
    await open('managers dropped (Arfat would lose access)',"r==='owner'||r==='manager'||r==='packing'","r==='owner'||r==='packing'",'arfat','bstockAssign','"nope","M"',true);
    await open('the QC Department recorders dropped (Haris would lose access)',"return typeof qcdCan==='function'&&qcdCan('disposition-record')===true;","return false;",'haris','bstockTransferCarton','"nope"',true);
    await open('any worker passes as a recorder',"return typeof qcdCan==='function'&&qcdCan('disposition-record')===true;","return true;",'waqas','packRecord','"nope"',false);
  }
  return s;
};

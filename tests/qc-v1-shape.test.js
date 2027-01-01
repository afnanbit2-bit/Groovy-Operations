/* QC flow v1: every rework / rework_undo document js/qc-flow.js builds passes a JS re-implementation of the field checks of
   qcEntryCreateOk + qcUndoOk in the drafted rules patch (qc-v1.readable.diff). Helpers strB/strM/szB/phBy are read as: size in range. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const KEYS=new Set('poId,type,status,flow,by,byName,byUid,at,day,month,dev,total,code,article,cutMaster,firstRecvAt,sizes,lotId,size,buckets,outcome,fault,note,undoes,reason'.split(','));
const MUST='poId,type,status,flow,by,byName,byUid,at,day,month,dev,total'.split(',');
const has=(d,k)=>Object.prototype.hasOwnProperty.call(d,k);
const str=(v,mn,mx)=>typeof v==='string'&&v.length>=mn&&v.length<=mx;
// returns a list of failed-check names (empty = the rules would accept the shape)
function rulesCheck(d,id,orig,nowMs){
  const f=[],chk=(n,c)=>{if(!c)f.push(n);};
  chk('only known keys',Object.keys(d).every(k=>KEYS.has(k)));
  chk('required keys',MUST.every(k=>has(d,k)));
  chk('poId',typeof d.poId==='string'&&/^PO-[0-9]{3,}$/.test(d.poId));
  chk('type',['receive','disp','rework','rework_undo'].indexOf(d.type)>-1);
  chk('outcome/undoes/reason only on rework types',['rework','rework_undo'].indexOf(d.type)>-1||!['outcome','undoes','reason'].some(k=>has(d,k)));
  chk('fault 1..40',!has(d,'fault')||str(d.fault,1,40));
  chk('note <=200',!has(d,'note')||str(d.note,0,200));
  const tag=d.type==='receive'?'R':d.type==='disp'?'D':d.type==='rework'?'W':'U';
  chk('id pattern',new RegExp('^'+d.poId+'-'+tag+'-[0-9]{13}-[A-Za-z0-9]{4}$').test(id));
  chk('status live, flow 2',d.status==='live'&&d.flow===2);
  chk('by',typeof d.by==='string'&&d.by.length>0);
  chk('byUid',typeof d.byUid==='string'&&d.byUid.length>0);
  chk('byName <=60',str(d.byName,0,60));
  chk('at',Number.isInteger(d.at)&&d.at>0&&Math.abs(d.at-nowMs)<=300000);
  chk('day/month',/^\d{4}-\d{2}-\d{2}$/.test(d.day)&&/^[0-9]{4}-[0-9]{2}$/.test(d.month)&&d.day.slice(0,7)===d.month);
  chk('dev <=60',str(d.dev,0,60));
  chk('total int 1..100000',Number.isInteger(d.total)&&d.total>=1&&d.total<=100000);
  chk('code/article/cutMaster/firstRecvAt',(!has(d,'code')||str(d.code,0,60))&&(!has(d,'article')||str(d.article,0,120))&&(!has(d,'cutMaster')||str(d.cutMaster,0,60))&&(!has(d,'firstRecvAt')||(typeof d.firstRecvAt==='number'&&d.firstRecvAt>=0)));
  const banned=k=>!k.some(x=>has(d,x));
  if(d.type==='rework'){
    chk('rework keys',has(d,'size')&&has(d,'outcome')&&banned(['sizes','lotId','buckets','undoes','reason']));
    chk('rework size/outcome/fault',str(d.size,1,10)&&['fixed','failed'].indexOf(d.outcome)>-1&&has(d,'fault')===(d.outcome==='failed'));
  }else if(d.type==='rework_undo'){
    chk('undo keys',has(d,'undoes')&&has(d,'reason')&&banned(['sizes','lotId','size','buckets','outcome','fault']));
    chk('undo reason 1..500, not blank, 5+',str(d.reason,5,500)&&!/^ +$/.test(d.reason));
    chk('undo id = original id with -U-',typeof d.undoes==='string'&&id===d.undoes.replace('-W-','-U-'));
    chk('undo original',!!orig&&orig.type==='rework'&&orig.status==='live'&&orig.poId===d.poId&&orig.total===d.total);
  }
  return f;
}
module.exports=async function(){
  const s=suite('qc-v1-shape');
  const a=harness.loadApp({files:[]});
  for(const f of ['js/ph-core.js','js/qc-flow.js'])vm.runInContext(read(f),a.ctx,{filename:f});
  const J=x=>JSON.parse(a.run('JSON.stringify('+x+')'));
  const T=1767225600000;
  s.section('the checker rejects bad shapes (so a pass means something)');
  const good={poId:'PO-100',type:'rework',status:'live',flow:2,by:'haris',byName:'H',byUid:'u',at:T,day:'2026-01-01',month:'2026-01',dev:'pc',total:3,size:'M',outcome:'fixed'};
  const gid='PO-100-W-'+T+'-aB3x';
  s.eq('handmade good rework passes',rulesCheck(good,gid,null,T).length,0);
  s.ok('qty key (old shape) fails',rulesCheck(Object.assign({qty:3},good),gid,null,T).length>0);
  s.ok('type undo (old) fails',rulesCheck(Object.assign({},good,{type:'undo'}),gid,null,T).length>0);
  s.ok('failed without fault fails',rulesCheck(Object.assign({},good,{outcome:'failed'}),gid,null,T).length>0);
  s.ok('fixed with fault fails',rulesCheck(Object.assign({},good,{fault:'fabric'}),gid,null,T).length>0);
  s.section('produced entries pass');
  const mk=o=>J('qcfReworkEntry('+JSON.stringify(Object.assign({poId:'PO-321',size:'L',total:5,outcome:'fixed',rand:'Zz09',by:'faizan',byName:'Faizan',byUid:'uid-f',at:T,dev:'pc qc-dept',po:{code:'X1',name:'Tee',cutMaster:'M-1',qcStartedAt:T-1000}},o))+')');
  const cases=[{},{outcome:'failed',fault:'stitching'},{outcome:'failed',fault:{type:'other',text:'needle broke'},note:'checked twice'},{total:100000},{by:'shahmeer'},{po:{}}];
  const logs=[];
  cases.forEach((c,i)=>{const r=mk(c);s.ok('case '+i+' builds',r.ok);if(!r.ok)return;s.eq('case '+i+' passes the rules check',rulesCheck(r.entry,r.id,null,T).join('; '),'');logs.push(Object.assign({id:r.id},r.entry));});
  const orig=logs[1];
  const u=J('qcfReworkUndo('+JSON.stringify(logs)+','+JSON.stringify({target:orig.id,reason:'wrong fault picked',by:'shahmeer',byName:'Shahmeer',byUid:'uid-s',at:T+10})+')');
  s.ok('undo builds',u.ok);
  s.eq('undo passes the rules check',rulesCheck(u.entry,u.id,orig,T+10).join('; '),'');
  s.ok('undo has no size/outcome/fault keys',!['size','outcome','fault','sizes','buckets','lotId'].some(k=>has(u.entry,k)));
  s.ok('5-char reason is the shortest that builds',J('qcfReworkUndo('+JSON.stringify(logs)+','+JSON.stringify({target:logs[0].id,reason:'1234',by:'shahmeer',byUid:'u',at:T})+')').ok===false&&J('qcfReworkUndo('+JSON.stringify(logs)+','+JSON.stringify({target:logs[0].id,reason:'12345',by:'shahmeer',byUid:'u',at:T})+')').ok===true);
  return s;
};

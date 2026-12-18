// @ts-nocheck
/* Port of the pure employee rules of js/hrm.js: the form check, masking for the audit rows, the provisional join date, duplicate usernames and the grade target / notice.
   Extracted from the original so it can be diffed; tests/hrmPure.parity.test.ts pulls the same functions out of js/hrm.js and compares. Globals the original reads
   (allEmployees, hrmPolicies, _payTodayPkt) are arguments here. */
import { ppolTargetGrade, ppolPolicy } from './ppol'
export const PAY_DAY_RE=/^\d{4}-\d{2}-\d{2}$/;
export function payDayNum(k){ // days since 1970-01-01, NaN for anything that is not a real calendar day
  if(typeof k!=='string'||!PAY_DAY_RE.test(k))return NaN;
  const[y,m,d]=k.split('-').map(Number);
  const t=Date.UTC(y,m-1,d),c=new Date(t);
  if(c.getUTCFullYear()!==y||c.getUTCMonth()!==m-1||c.getUTCDate()!==d)return NaN;
  return Math.round(t/86400000);
}
export function hrmDigits(x){return String(x==null?'':x).replace(/\D/g,'');}
export function hrmEmployeeFormError(data,rawSalary,base,others,payToday){
  const isNew=!base;
  const changed=(f,norm)=>isNew||String(norm?norm(data[f]):data[f]==null?'':data[f]).trim()!==String(norm?norm(base[f]):base[f]==null?'':base[f]).trim();
  const raw=String(rawSalary==null?'':rawSalary).trim();
  if(changed('basicSalary')&&raw!==''&&(!/^\d+(\.\d+)?$/.test(raw)||!isFinite(Number(raw))))
    return/^-/.test(raw)?'Basic salary cannot be negative. Enter 0 or more.':'Basic salary must be a number, for example 35000.';
  if(data.joinDate&&changed('joinDate')){
    const j=data.joinDate;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(j)||isNaN(Date.parse(j+'T00:00:00Z')))return'Join date is not a real date. Pick it from the calendar.';
    if(j<'2000-01-01')return'Join date cannot be before 2000. Check the year.';
    const lim=new Date(Date.parse(payToday+'T00:00:00Z')+86400000).toISOString().slice(0,10);
    if(j>lim)return'Join date cannot be in the future. Check the date.';
  }
  if(data.cnic&&changed('cnic')){
    if(!/^(\d{5}-\d{7}-\d|\d{13})$/.test(data.cnic))return'CNIC must be 13 digits, like 12345-1234567-1.';
    const d=hrmDigits(data.cnic),o=others.find(x=>hrmDigits(x.cnic)===d);
    if(o)return`This CNIC already belongs to ${o.name||'another employee'}. Check the number.`;
  }
  if(data.k40UserId&&changed('k40UserId')){
    const o=others.find(x=>String(x.k40UserId==null?'':x.k40UserId).trim()===data.k40UserId);
    if(o)return`K40 ID ${data.k40UserId} is already used by ${o.name||'another employee'}. Each person needs their own.`;
  }
  return'';
}
export function hrmMaskLast4(x){const t=String(x==null?'':x).replace(/[^0-9A-Za-z]/g,'');return t?(t.length>4?'****'+t.slice(-4):'****'):'(none)';}
export function provisionalJoinDateValue(allEmployees){
  const counts={};
  allEmployees.forEach(e=>{ if(e.joinDate)counts[e.joinDate]=(counts[e.joinDate]||0)+1; });
  let best=null,n=0;
  Object.entries(counts).forEach(([d,c])=>{ if(c>n){best=d;n=c;} });
  return n>=5?best:null;
}
export function isProvisionalJoinDate(emp,seedDate,allEmployees){
  if(!emp.joinDate)return true;
  if(seedDate===undefined)seedDate=provisionalJoinDateValue(allEmployees);
  return seedDate!=null&&emp.joinDate===seedDate;
}
export function hrmGradeTarget(empBase,over,hrmPolicies){
  try{
    const emp=Object.assign({},empBase||{},over||{});
    const t=ppolTargetGrade(emp,ppolPolicy(hrmPolicies||{}));
    if(!t||typeof t.grade!=='string')return null;
    const kind=typeof t.basis==='string'?t.basis:((t.basis&&t.basis.kind)||'');
    const from=(empBase&&empBase.paygrade)||'';
    return{from,to:t.grade,basis:kind,change:!!t.grade&&kind!=='stored'&&emp.status!=='inactive'&&t.grade!==from};
  }catch(e){try{console.warn('grade target failed',e);}catch(_e){}return null;}
}
export function hrmGradeChangeText(g,why){
  if(!g||!g.change)return'';
  return`${g.from?`Grade will change ${g.from} → ${g.to}`:`Grade will be set to ${g.to}`} — this changes the loan limit and the staff discount.${why||''}`;
}
export function hrmFindDuplicateEmployees(allEmployees){
  const byUser={};
  for(const e of allEmployees){
    if(e.status==='inactive')continue;
    const key=String(e.username||'').trim().toLowerCase();
    if(!key)continue;
    (byUser[key]=byUser[key]||[]).push(e);
  }
  const groups=[];
  for(const[username,list]of Object.entries(byUser)){
    if(list.length>1)groups.push({username,list});
  }
  return groups;
}

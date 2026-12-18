// @ts-nocheck
/* Port of the pure decisions in js/loans-policy.js (the plan for a request, the judgement on approve, legacy-loan guard, the calculated fields the document carries, the approval
   patch) and of js/hrm.js loanRemoveEffect. Kept line-for-line so it can be diffed; tests/loans.parity.test.ts loads the original in a vm and compares.
   Not ported: the reads, the transaction runner and the notices (src/stores/loans.ts does those through the data layer). */
import { ppolPolicy, ppolLoanPlan, ppolIsLegacy, ppolLoanSuggestLegacy } from './ppol'

export const PLN_REASON_MAX=300;
export function plnClean(s){return String(s==null?'':s).replace(/\s+/g,' ').trim();}
export function plnFmt(n){
  const v=Math.round(Number(n)||0);
  return 'PKR '+v.toLocaleString('en-PK');
}
export function plnToday(){return new Date(Date.now()+5*3600000).toISOString().slice(0,10);}
// 'YYYY-MM' n months after ym
export function plnMonthAdd(ym,n){
  const y=Number(ym.slice(0,4)),m=Number(ym.slice(5,7)),t=y*12+(m-1)+n,ny=Math.floor(t/12),nm=t-ny*12+1;
  return ny+'-'+(nm<10?'0':'')+nm;
}
export function plnAmountIn(v){
  if(typeof v==='number')return v;
  return String(v==null?'':v).trim();
}
export function plnMonthsIn(v){
  if(v===null||v===undefined)return null;
  if(typeof v==='number')return v;
  const t=String(v).trim();
  return t===''?null:t;
}
export function plnLeft(l){
  const r=l&&l.remainingBalance;
  const n=Math.round(Number(r===undefined||r===null?(l&&l.totalAmount):r));
  return isFinite(n)&&n>0?n:0;
}
export function plnCompute(a){
  const pol=ppolPolicy(a.policy);
  const prov=!!a.provisional;
  const others=(a.loans||[]).filter(l=>l&&l._id!==a.selfId);
  return{pol,plan:ppolLoanPlan(a.emp,plnAmountIn(a.principal),plnMonthsIn(a.months),pol,{today:a.today,loans:others,joinDateProvisional:prov})};
}
export function plnFigures(plan){return{installment:plan.installment,total:plan.total,months:plan.months,grade:plan.grade};}
export function plnMoved(expect,plan){
  if(!expect||typeof expect!=='object')return'';
  const diffs=[];
  const money=(k,label)=>{if(expect[k]!==undefined&&expect[k]!==null&&expect[k]!==plan[k])diffs.push(`${label} ${plnFmt(expect[k])} → ${plan[k]===null?'—':plnFmt(plan[k])}`);};
  money('installment','installment');money('total','total to repay');
  if(expect.months!==undefined&&expect.months!==null&&expect.months!==plan.months)diffs.push(`months ${expect.months} → ${plan.months===null?'—':plan.months}`);
  if(expect.grade&&expect.grade!==plan.grade)diffs.push(`grade ${expect.grade} → ${plan.grade||'—'}`);
  return diffs.join('; ');
}
export function plnActiveLegacy(loans,selfId){
  return(Array.isArray(loans)?loans:[]).filter(l=>l&&typeof l==='object'&&l._id!==selfId&&(l.status==='active'||l.status==='paused')&&plnLeft(l)>0&&ppolIsLegacy(l));
}
export function plnLegacyText(list){
  const n=list.length;
  const left=list.map(l=>plnFmt(plnLeft(l))).join(' + ');
  const paused=list.filter(l=>l.status==='paused').length;
  const what=paused===n?(n===1?'an older loan, paused':n+' older loans, all paused'):(paused?n+' older loans (some paused)':(n===1?'an older loan running':n+' older loans running'));
  return`This person still has ${what} (${left} left). The app keeps only one monthly installment figure per person, so a new loan cannot be approved beside ${n===1?'it':'them'} — it would replace the older loan's installment (and resuming a paused loan would replace the new one's). Wait until ${n===1?'that loan is':'those loans are'} finished or removed, then approve this one.`;
}
export function plnFail(code,message,extra){return Object.assign({ok:false,code,message},extra||{});}
/* The decision on the data given. a.actor = {u,name} of the person judging (the main app reads `session`). */
export function plnJudge(a){
  const c=plnCompute(a),plan=c.plan;
  if(plan.problems.length)return plnFail('not-allowed',plan.problems.map(p=>p.text).join(' '),{plan});
  const leg=plnActiveLegacy(a.loans,a.selfId);
  if(leg.length)return plnFail('legacy-loan',plnLegacyText(leg),{plan});
  const mv=plnMoved(a.expect,plan);
  if(mv)return plnFail('moved',`The figures changed since ${a.direct?'the screen was shown':'this loan was requested'}: ${mv}. ${a.direct?'Reload the page and look at the figures again.':'Reject this request and ask for a new one.'}`,{plan});
  let override=null;
  if(plan.reasons.length){
    const text=plnClean(a.override&&a.override.reason);
    if(!text)return plnFail('eligibility','Not eligible: '+plan.reasons.map(r=>r.text).join(' ')+' An owner can approve it anyway with a written reason.',{plan});
    if(text.length>PLN_REASON_MAX)return plnFail('invalid',`The reason must be ${PLN_REASON_MAX} characters or fewer.`,{plan});
    const s=a.actor||null;
    override={by:s?s.u:'',byName:s?s.name:'',at:Date.now(),reason:text};
  }
  return{ok:true,plan,pol:c.pol,override};
}
export function plnSnapshotOf(pol,grade){
  const row=pol.loanTable[grade]||{};
  return{maxMultiple:row.maxMultiple,maxMonths:row.maxMonths,maxInstallmentPct:row.maxInstallmentPct,minServiceMonths:row.minServiceMonths,
    coolOffDays:pol.loanRules.coolOffDays,interestPct:pol.loanRules.interestPct,oneActive:pol.loanRules.oneActive};
}
export function plnEligibility(plan){return{ok:plan.reasons.length===0,reasons:plan.reasons.map(r=>({code:r.code,text:r.text}))};}
export function plnCalcFields(plan){
  return{calcInstallment:plan.installment,calcMonths:plan.months,gradeAtApproval:plan.grade,principal:plan.principal,interestAmount:plan.interestAmount,
    totalAmount:plan.total,monthlyDeduction:plan.installment,totalMonths:plan.months,basisAmount:plan.basisAmount,basisKind:plan.basisKind};
}
/* The fields an approval writes on the loan, and the employee patch (loanBalance + loanMonthlyDeduction). */
export function plnApprovalPatch(d,emp,today,actor,now){
  const plan=d.plan;
  const startMonth=today.slice(0,7),endMonth=plnMonthAdd(startMonth,plan.months-1);
  const s=actor||null;
  const approval=Object.assign({
    status:'active',approvedBy:s?s.name:'',approvedByU:s?s.u:'',approvedAt:now,startMonth,endMonth,
    policySnapshot:plnSnapshotOf(d.pol,plan.grade),eligibility:plnEligibility(plan),override:d.override
  },plnCalcFields(plan));
  const empPatch={loanBalance:Math.round(Number(emp.loanBalance)||0)+plan.total,loanMonthlyDeduction:plan.installment,updatedAt:now};
  return{approval,empPatch};
}
/* The loan document a request writes (status pending). */
export function plnRequestDoc(id,emp,plan,input,actor,now){
  const reason=plnClean(input.reason),note=plnClean(input.note);
  const s=actor||null;
  const data=Object.assign({
    id,employeeId:emp._id,employeeName:emp.name||'',
    startMonth:'',endMonth:'',reason,approvedBy:'',approvedAt:null,status:'pending',paidVia:'',paidOn:'',
    remainingBalance:plan.total,paymentHistory:[],notes:'',
    eligibility:plnEligibility(plan),override:null,
    requestedBy:s?s.u:'',requestedByName:s?s.name:'',requestedAt:now,createdVia:'policy'
  },plnCalcFields(plan));
  if(note)data.requestNote=note;
  return data;
}
/* js/hrm.js _loanRemoveEffect: what to write on the employee when an ACTIVE loan is removed. allLoans = every loan. */
export function loanRemoveEffect(l,emp,allLoans){
  if(!emp||l.status!=='active')return null;
  const before=Number(emp.loanMonthlyDeduction)||0;
  const others=allLoans.filter(x=>x._id!==l._id&&x.employeeId===l.employeeId&&x.status==='active').sort((a,b)=>(b.approvedAt||0)-(a.approvedAt||0));
  const after=others.length?(Number(others[0].monthlyDeduction)||0):0;
  return before===after?null:{monthlyBefore:before,monthlyAfter:after};
}
export { ppolIsLegacy, ppolLoanSuggestLegacy };

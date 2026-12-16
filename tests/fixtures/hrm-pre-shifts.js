/* The late rule exactly as it was BEFORE shift templates (Dec 2026): js/hrm.js at commit f95f14a, copied verbatim (nothing edited,
   nothing added but this comment): _attLateCutoffFor, _isLatePunch, _attLateMinutes, getMyMonthSummary, _computeAttendanceRange and
   _computeOneRow. tests/hrm-shifts.test.js loads these under an _old prefix beside the new code and compares results with the
   shift-templates switch OFF; when the commit is available in the checkout it also checks that this file still equals what
   `git show f95f14a:js/hrm.js` holds. It is a REFERENCE copy: nothing in the app loads it. */

function _attLateCutoffFor(emp){
  const policies=hrmPolicies||HRM_DEFAULT_POLICIES;
  if(policies.lateCutoffActive===false)return null;
  const start=String((emp&&emp.shiftStart)||policies.defaultShiftStart||HRM_DEFAULT_POLICIES.defaultShiftStart).trim();
  if(!/^\d{2}:\d{2}$/.test(start))return null;
  const grace=Math.max(0,Number(policies.lateGraceMinutes!=null?policies.lateGraceMinutes:HRM_DEFAULT_POLICIES.lateGraceMinutes)||0);
  if(!grace)return start;
  const[h,m]=start.split(':').map(Number);
  const total=h*60+m+grace;
  const hh=String(Math.floor(total/60)%24).padStart(2,'0');
  const mm=String(total%60).padStart(2,'0');
  return`${hh}:${mm}`;
}

function _isLatePunch(p,emp){
  if(!p||!p.time)return false;
  const cut=_attLateCutoffFor(emp);
  return!!(cut&&p.time>cut);
}

function _attLateMinutes(time,emp){
  if(!time)return 0;
  const cut=_attLateCutoffFor(emp);
  if(!cut)return 0;
  return _attMinutesBetween(cut,time);
}

async function getMyMonthSummary(k40UserId){
  const k40=String(k40UserId==null?'':k40UserId).trim();
  if(!k40)return{present:0,late:0,absent:0,lateCount:0};
  try{
    const now=new Date();
    const yyyy=now.getFullYear(),mm=String(now.getMonth()+1).padStart(2,'0');
    const dayOfMonth=now.getDate();
    // Resolve the employee so late cutoff respects their per-employee shiftStart.
    const emp=allEmployees.find(e=>String(e.k40UserId||'').trim()===k40)||null;
    let present=0,late=0,absent=0;
    for(let d=1;d<=dayOfMonth;d++){
      const dd=String(d).padStart(2,'0');
      const date=`${yyyy}-${mm}-${dd}`;
      const dayOfWeek=new Date(date+'T00:00:00').getDay(); // 0=Sun ... 6=Sat
      const isSunday=dayOfWeek===0;
      const snap=await rtdbGet(rtdbRef(rtdb,`attendance/${date}/${k40}`));
      if(snap.exists()){
        // Any punch on the day = present (regardless of IN or OUT type)
        const punches=Object.values(snap.val()||{}).sort((a,b)=>(a.timestamp||'').localeCompare(b.timestamp||''));
        if(punches.length){
          present++;
          const firstIn=punches.find(p=>p.type==='in')||punches[0];
          if(_isLatePunch(firstIn,emp))late++;
        } else if(!isSunday){
          absent++;
        }
      } else if(!isSunday){
        // Absent only counts on working days (Mon–Sat); Sundays are off
        absent++;
      }
    }
    return{present,late,absent,lateCount:late};
  }catch(e){return{present:0,late:0,absent:0,lateCount:0};}
}

async function _computeAttendanceRange(startDay,endDay,opts){
  opts=opts||{};
  let lastDay=endDay;
  if(opts.today&&lastDay>opts.today)lastDay=opts.today;
  const byEmp={};
  allEmployees.forEach(e=>{ byEmp[e._id]={present:0,late:0,absent:0}; });

  // Read each day in parallel via .get (one network call per day)
  const days=[];
  if(!isNaN(_payDayNum(startDay))&&!isNaN(_payDayNum(lastDay))){
    for(let d=startDay,n=0;d<=lastDay&&n<400;d=_payAddDays(d,1),n++)days.push(d);
  }
  // A day whose read FAILED looks exactly like a day nobody punched (the snapshot is null either way), so the failures are
  // recorded: the payroll page says "could not be read" instead of blaming a holiday, and the result is never cached.
  const failedDays=[];
  const snaps=await Promise.all(days.map(date=>rtdbGet(rtdbRef(rtdb,`attendance/${date}`)).catch(()=>{failedDays.push(date);return null;})));
  failedDays.sort();
  const tag=opts.tag||'[Att Range]';
  const label=opts.label||`${startDay}..${endDay}`;

  // ── Diagnostic: surface K40 ID mismatches ──
  const firstWithData=snaps.find(s=>s&&s.exists());
  if(firstWithData){
    const sampleKeys=Object.keys(firstWithData.val()||{}).map(k=>`"${k}"`);
    const empIds=allEmployees.map(e=>({name:e.name,k40:e.k40UserId,type:typeof e.k40UserId})).filter(x=>x.k40);
    const empKeys=empIds.map(x=>String(x.k40).trim());
    const matched=sampleKeys.filter(k=>empKeys.includes(k.replace(/^"|"$/g,'')));
    const unmatchedFB=sampleKeys.filter(k=>!empKeys.includes(k.replace(/^"|"$/g,'')));
    const unmatchedEmp=empIds.filter(x=>!sampleKeys.includes(`"${String(x.k40).trim()}"`));
    console.log(tag,label,'sample day Firebase keys:',sampleKeys.join(', '));
    console.log(tag+' Employee K40 IDs:',empIds);
    console.log(tag+' Matched:',matched.length,'Unmatched in Firebase:',unmatchedFB,'Employees with no Firebase data:',unmatchedEmp.map(x=>`${x.name}(${x.k40})`));
  } else {
    console.log(tag,label,opts.tag?'no attendance data found for any day in month':'no attendance data found for any day in range');
  }

  // Days nobody punched are only worth a warning before today (today is still
  // filling up) and only when somebody is tracked by the clock at all.
  const noPunchBefore=opts.today||_payTodayPkt();
  const failedSet=new Set(failedDays);
  const trackedCount=allEmployees.filter(e=>String(e.k40UserId==null?'':e.k40UserId).trim()).length;
  const noPunchDays=[];
  snaps.forEach((snap,idx)=>{
    const date=days[idx];
    const isSunday=_payDow(date)===0; // 0=Sun ... 6=Sat
    const data=snap&&snap.exists()?snap.val():null;
    const punchesByUser=_attPunchesByUser(data);
    let anyPunch=false;

    allEmployees.forEach(e=>{
      // Robust K40 lookup: trim + stringify both sides
      const k40=String(e.k40UserId==null?'':e.k40UserId).trim();
      // Skip employees with no K40 device ID (typically management — not tracked by clock)
      if(!k40)return;
      const u=punchesByUser[k40];
      // Present if there is at least one punch record (any type) for the day
      const hasAnyPunch=u&&Array.isArray(u.punches)&&u.punches.length>0;
      if(hasAnyPunch){
        anyPunch=true;
        byEmp[e._id].present++;
        if(u.firstIn&&_isLatePunch(u.firstIn,e))byEmp[e._id].late++;
      } else if(!isSunday){
        // Absent only on working days (Mon–Sat). Sundays are off and not counted.
        byEmp[e._id].absent++;
      }
    });
    // a day that could not be read is reported as that (failedDays), not as a day nobody punched
    if(trackedCount&&!anyPunch&&!isSunday&&date<noPunchBefore&&!failedSet.has(date))noPunchDays.push(date);
  });
  return{byEmp,startDay,endDay:lastDay,days,noPunchDays,failedDays,trackedCount};
}

function _computeOneRow(emp,att,policies,period){
  const cycle=period?_payCycleOf(period.cycle):'monthly';
  const wd=(policies&&policies.workingDaysPerMonth)||30;
  const present=att?(att.present||0):0;
  const late=att?(att.late||0):0;
  const actualAbsent=att?(att.absent||0):0;
  const lateAbsentEquivalent=Math.floor(late/3);
  const effectiveAbsentDays=actualAbsent+lateAbsentEquivalent;
  // What the period pays. The daily rate is always the MONTHLY figure over the
  // policy's working days, so a day costs the same on every cycle.
  const basePay=_payBase(emp.basicSalary||0,cycle);
  const dailyRate=(emp.basicSalary||0)/wd;
  const absentDeduction=Math.min(Math.round(effectiveAbsentDays*dailyRate),basePay);
  const grossSalary=Math.max(0,Math.round(basePay-absentDeduction));
  // Purchasing is a monthly figure: charged in proportion on a shorter cycle.
  const purchasingDeduction=Math.max(0,_payProrate(emp.purchasingDeduction||0,cycle));
  const otherDeductions=0;
  // What the pay can still carry once purchasing/other are taken: the advance
  // goes first, then the loan. Neither is taken beyond its balance or the pay,
  // and what is taken is exactly what the balances drop by when it is paid.
  const available=Math.max(0,grossSalary-purchasingDeduction-otherDeductions);
  const advanceBalance=Math.max(0,Math.round(emp.advanceBalance||0));
  const advanceDeduction=Math.min(advanceBalance,available);
  const loanBalance=Math.max(0,Math.round(emp.loanBalance||0));
  const loanMonthly=Math.max(0,Math.round(emp.loanMonthlyDeduction||0));
  const installment=loanMonthly>0?_payProrate(loanMonthly,cycle):0;
  const loanDeduction=Math.max(0,Math.min(installment,loanBalance,available-advanceDeduction));
  // A loan with no fixed installment is "variable": the owner types the amount on the payslip.
  const loanVariable=loanBalance>0&&loanMonthly<=0;
  const totalDeductions=advanceDeduction+loanDeduction+purchasingDeduction+otherDeductions;
  const netPayable=Math.max(0,Math.round(grossSalary-totalDeductions));
  return{
    employeeId:emp._id,
    employeeName:emp.name,
    designation:emp.designation||'',
    department:emp.department||'',
    paygrade:emp.paygrade||'',
    basicSalary:cycle==='monthly'?(emp.basicSalary||0):basePay,
    workingDays:wd,
    presentDays:present,
    lateDays:late,
    lateAbsentEquivalent,
    effectiveAbsentDays,
    actualAbsentDays:actualAbsent,
    dailyRate:Math.round(dailyRate),
    absentDeduction,
    grossSalary,
    advanceDeduction,
    loanDeduction,
    purchasingDeduction,
    otherDeductions,
    totalDeductions,
    netPayable,
    k40UserId:emp.k40UserId||'',
    monthlyBasic:emp.basicSalary||0,
    cycle,
    loanVariable
  };
}

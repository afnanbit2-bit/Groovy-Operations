/* The payroll engine exactly as it was BEFORE pay cycles (Dec 2026): js/hrm.js at commit e00b0ed,
   _computeMonthlyAttendance and _computeOneRow, copied verbatim (nothing edited, nothing added but this comment).
   tests/hrm-payroll-cycles.test.js loads this beside the new code and compares the two; when the commit is
   available in the checkout it also checks that this file still equals what `git show e00b0ed:js/hrm.js`
   holds. It is a REFERENCE copy: nothing in the app loads it. */
async function _computeMonthlyAttendance(monthKey){
  // monthKey = YYYY-MM
  const[yyyy,mm]=monthKey.split('-').map(Number);
  const today=new Date();
  const isCurrent=(today.getFullYear()===yyyy&&(today.getMonth()+1)===mm);
  // Don't cache the current month — it changes throughout the day
  if(!isCurrent&&monthlyAttendanceCache[monthKey])return monthlyAttendanceCache[monthKey];
  const lastDay=isCurrent?today.getDate():new Date(yyyy,mm,0).getDate();
  const byEmp={};
  allEmployees.forEach(e=>{ byEmp[e._id]={present:0,late:0,absent:0}; });

  // Read each day in parallel via .get (one network call per day; bounded ≤31)
  const days=[];
  for(let d=1;d<=lastDay;d++)days.push(`${monthKey}-${String(d).padStart(2,'0')}`);
  const snaps=await Promise.all(days.map(date=>rtdbGet(rtdbRef(rtdb,`attendance/${date}`)).catch(()=>null)));

  // ── Diagnostic: surface K40 ID mismatches ──
  const firstWithData=snaps.find(s=>s&&s.exists());
  if(firstWithData){
    const sampleKeys=Object.keys(firstWithData.val()||{}).map(k=>`"${k}"`);
    const empIds=allEmployees.map(e=>({name:e.name,k40:e.k40UserId,type:typeof e.k40UserId})).filter(x=>x.k40);
    const empKeys=empIds.map(x=>String(x.k40).trim());
    const matched=sampleKeys.filter(k=>empKeys.includes(k.replace(/^"|"$/g,'')));
    const unmatchedFB=sampleKeys.filter(k=>!empKeys.includes(k.replace(/^"|"$/g,'')));
    const unmatchedEmp=empIds.filter(x=>!sampleKeys.includes(`"${String(x.k40).trim()}"`));
    console.log('[Monthly Att]',monthKey,'sample day Firebase keys:',sampleKeys.join(', '));
    console.log('[Monthly Att] Employee K40 IDs:',empIds);
    console.log('[Monthly Att] Matched:',matched.length,'Unmatched in Firebase:',unmatchedFB,'Employees with no Firebase data:',unmatchedEmp.map(x=>`${x.name}(${x.k40})`));
  } else {
    console.log('[Monthly Att]',monthKey,'no attendance data found for any day in month');
  }

  snaps.forEach((snap,idx)=>{
    const date=days[idx];
    const dayOfWeek=new Date(date+'T00:00:00').getDay(); // 0=Sun ... 6=Sat
    const isSunday=dayOfWeek===0;
    const data=snap&&snap.exists()?snap.val():null;
    const punchesByUser=_attPunchesByUser(data);

    allEmployees.forEach(e=>{
      // Robust K40 lookup: trim + stringify both sides
      const k40=String(e.k40UserId==null?'':e.k40UserId).trim();
      // Skip employees with no K40 device ID (typically management — not tracked by clock)
      if(!k40)return;
      const u=punchesByUser[k40];
      // Present if there is at least one punch record (any type) for the day
      const hasAnyPunch=u&&Array.isArray(u.punches)&&u.punches.length>0;
      if(hasAnyPunch){
        byEmp[e._id].present++;
        if(u.firstIn&&_isLatePunch(u.firstIn,e))byEmp[e._id].late++;
      } else if(!isSunday){
        // Absent only on working days (Mon–Sat). Sundays are off and not counted.
        byEmp[e._id].absent++;
      }
    });
  });

  const result={byEmp,monthKey};
  if(!isCurrent)monthlyAttendanceCache[monthKey]=result;
  return result;
}

// Calculate a payroll row for a single employee given attendance summary.
function _computeOneRow(emp,att,policies){
  const wd=(policies&&policies.workingDaysPerMonth)||30;
  const present=att?(att.present||0):0;
  const late=att?(att.late||0):0;
  const actualAbsent=att?(att.absent||0):0;
  const lateAbsentEquivalent=Math.floor(late/3);
  const effectiveAbsentDays=actualAbsent+lateAbsentEquivalent;
  const dailyRate=(emp.basicSalary||0)/wd;
  const absentDeduction=Math.round(effectiveAbsentDays*dailyRate);
  const grossSalary=Math.max(0,Math.round((emp.basicSalary||0)-absentDeduction));
  const advanceDeduction=Math.max(0,Math.round(emp.advanceBalance||0));
  const loanDeduction=Math.max(0,Math.round(emp.loanMonthlyDeduction||0));
  const purchasingDeduction=Math.max(0,Math.round(emp.purchasingDeduction||0));
  const otherDeductions=0;
  const totalDeductions=advanceDeduction+loanDeduction+purchasingDeduction+otherDeductions;
  const netPayable=Math.max(0,Math.round(grossSalary-totalDeductions));
  return{
    employeeId:emp._id,
    employeeName:emp.name,
    designation:emp.designation||'',
    department:emp.department||'',
    paygrade:emp.paygrade||'',
    basicSalary:emp.basicSalary||0,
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
    k40UserId:emp.k40UserId||''
  };
}

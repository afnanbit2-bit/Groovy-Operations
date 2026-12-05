/* The month-keyed payroll screens exactly as they were BEFORE the period surfaces (Dec 2026, step 3): js/hrm.js at commit 9fd7991 (pay-cycles step 2),
   copied verbatim except that each function is renamed `__pre_...` so it can sit beside the new one in the same test context
   (the only edit: the name it is assigned to, and the one internal call from the KPI to the pending-months function).
   They are exportPayrollExcel, exportPayrollPDF, downloadPayslipPDF, _myLastPayslip, _pendingPayrollMonths and
   _populateOwnerPayrollKPI. tests/hrm-payroll-surfaces.test.js runs them against the new ones on MONTHLY data and requires the same
   results; when the commit is in the checkout it also checks that this file still matches what `git show 9fd7991:js/hrm.js`
   holds. It is a REFERENCE copy: nothing in the app loads it. */
window.__pre_exportPayrollExcel=function(){
  if(!_payrollComputed||!_payrollComputed.rows.length)return showToast('Process the month first.',true);
  if(typeof XLSX==='undefined')return showToast('Excel library not loaded yet, retry in a moment.',true);
  const monthLabel=_payrollMonthLabel(_payrollComputed.monthKey);
  const header=['#','Employee','Designation','Department','Grade','Basic','Days','Present','Late','Late→Abs','Effective Absent','Daily Rate','Absent Deduction','Gross','Advance','Loan','Other','Total Deductions','Net Salary'];
  const data=[
    [`Groovy Operations — Salary Sheet ${monthLabel}`],
    [],
    header
  ];
  _payrollComputed.rows.forEach((r,i)=>{
    data.push([
      i+1,r.employeeName,r.designation,r.department,r.paygrade,r.basicSalary,r.workingDays,
      r.presentDays,r.lateDays,r.lateAbsentEquivalent,r.effectiveAbsentDays,r.dailyRate,
      r.absentDeduction,r.grossSalary,r.advanceDeduction,r.loanDeduction,
      (r.otherDeductions||0)+(r.purchasingDeduction||0),r.totalDeductions,r.netPayable
    ]);
  });
  const t=_payrollComputed.totals;
  data.push([]);
  data.push(['','TOTAL','','','','','','','','','','','',t.gross,t.advance,t.loan,t.other,t.deductions,t.net]);
  const ws=XLSX.utils.aoa_to_sheet(data);
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Salary');
  XLSX.writeFile(wb,`Groovy-Salary-${_payrollComputed.monthKey}.xlsx`);
};

window.__pre_exportPayrollPDF=function(){
  if(!_payrollComputed||!_payrollComputed.rows.length)return showToast('Process the month first.',true);
  if(!window.jspdf)return showToast('PDF library not loaded yet, retry in a moment.',true);
  if(window.__usePrintEngine&&typeof window.printDocument==='function'){
    const t=_payrollComputed.totals,mk=_payrollComputed.monthKey;
    return window.printDocument({type:'generic',data:{
      documentType:'Salary Sheet',documentNumber:mk,id:mk,
      title:'Salary Sheet',subtitle:_payrollMonthLabel(mk),
      bodyHtml:`<p>Employees: ${_payrollComputed.rows.length}</p><p>Gross: ${_hrmFmtPKR(t.gross)}</p><p>Advance: ${_hrmFmtPKR(t.advance)}</p><p>Loan: ${_hrmFmtPKR(t.loan)}</p><p>Other: ${_hrmFmtPKR(t.other)}</p><p>Net Payable: ${_hrmFmtPKR(t.net)}</p><p>Prepared by: ${session.name}</p>`
    }});
  }
  const{jsPDF}=window.jspdf;
  const pdf=new jsPDF({unit:'mm',format:'a4',orientation:'landscape'});
  const monthLabel=_payrollMonthLabel(_payrollComputed.monthKey);
  pdf.setFont('helvetica','bold');pdf.setFontSize(14);
  pdf.text('Groovy Operations — Salary Sheet',14,14);
  pdf.setFont('helvetica','normal');pdf.setFontSize(10);
  pdf.text(monthLabel,14,20);
  pdf.text(`Prepared by: ${session.name}`,14,25);
  pdf.text(`Generated: ${new Date().toLocaleString('en-GB')}`,14,30);
  // Table
  const cols=['#','Employee','Grade','Basic','Days','P','A','Gross','Advance','Loan','Other','Net'];
  const colWidths=[8,52,12,20,10,10,10,22,22,18,18,24];
  let x=14,y=40;
  pdf.setFillColor(26,26,46);pdf.setTextColor(255);pdf.setFont('helvetica','bold');pdf.setFontSize(9);
  pdf.rect(14,y-5,colWidths.reduce((a,b)=>a+b,0),7,'F');
  cols.forEach((c,i)=>{pdf.text(c,x+1,y);x+=colWidths[i];});
  y+=4;pdf.setTextColor(0);pdf.setFont('helvetica','normal');pdf.setFontSize(8);
  _payrollComputed.rows.forEach((r,idx)=>{
    if(y>195){pdf.addPage();y=20;}
    x=14;
    const cells=[String(idx+1),(r.employeeName||'').slice(0,28),r.paygrade||'',_hrmFmtPKR(r.basicSalary).replace('PKR ',''),String(r.workingDays||30),String(r.presentDays||0),String(r.effectiveAbsentDays||0),_hrmFmtPKR(r.grossSalary).replace('PKR ',''),_hrmFmtPKR(r.advanceDeduction).replace('PKR ',''),_hrmFmtPKR(r.loanDeduction).replace('PKR ',''),_hrmFmtPKR((r.otherDeductions||0)+(r.purchasingDeduction||0)).replace('PKR ',''),_hrmFmtPKR(r.netPayable).replace('PKR ','')];
    if(idx%2===0){pdf.setFillColor(248,248,248);pdf.rect(14,y-3,colWidths.reduce((a,b)=>a+b,0),5,'F');}
    cells.forEach((c,i)=>{pdf.text(c,x+1,y);x+=colWidths[i];});
    y+=5;
  });
  // Totals
  const t=_payrollComputed.totals;
  if(y>190){pdf.addPage();y=20;}
  x=14;y+=2;
  pdf.setFillColor(26,26,46);pdf.setTextColor(255);pdf.setFont('helvetica','bold');pdf.setFontSize(9);
  pdf.rect(14,y-3,colWidths.reduce((a,b)=>a+b,0),6,'F');
  const totals=['','TOTAL','','','','','',_hrmFmtPKR(t.gross).replace('PKR ',''),_hrmFmtPKR(t.advance).replace('PKR ',''),_hrmFmtPKR(t.loan).replace('PKR ',''),_hrmFmtPKR(t.other).replace('PKR ',''),_hrmFmtPKR(t.net).replace('PKR ','')];
  totals.forEach((c,i)=>{pdf.text(c,x+1,y);x+=colWidths[i];});
  y+=14;pdf.setTextColor(0);pdf.setFont('helvetica','normal');pdf.setFontSize(9);
  pdf.text('Approved by: __________________________',14,y);
  pdf.text(`Date: __________________`,200,y);
  pdf.save(`Groovy-Salary-${_payrollComputed.monthKey}.pdf`);
};

window.__pre_downloadPayslipPDF=function(slipId,employeeId){
  if(!window.jspdf)return showToast('PDF library not loaded yet.',true);
  let slip=null;
  if(slipId)slip=allPayslips.find(s=>s._id===slipId);
  else if(_payrollComputed){
    const r=_payrollComputed.rows.find(x=>x.employeeId===employeeId);
    if(r)slip={...r,month:r.month||_payCurrentPeriod().month};
  }
  if(!slip)return showToast('Payslip not found.',true);
  if(window.__usePrintEngine&&typeof window.printDocument==='function'){
    const ml=_payrollMonthLabel(slip.month||_payrollMonth);
    const emp=allEmployees.find(e=>e._id===slip.employeeId);
    const earnings=[['Basic Salary',slip.basicSalary||0]];
    const deductions=[];
    if(slip.absentDeduction)deductions.push(['Absent Deduction ('+(slip.effectiveAbsentDays||0)+' days × '+_hrmFmtPKR(slip.dailyRate||0)+')',slip.absentDeduction]);
    if(slip.advanceDeduction)deductions.push(['Advance Deduction',slip.advanceDeduction]);
    if(slip.loanDeduction)deductions.push(['Loan Deduction',slip.loanDeduction]);
    const otherDed=(slip.purchasingDeduction||0)+(slip.otherDeductions||0);
    if(otherDed)deductions.push(['Other / Purchasing',otherDed]);
    if(!deductions.length)deductions.push(['None',0]);
    return window.printDocument({type:'payslip',data:{
      employeeName:slip.employeeName||'—',
      employeeId:slip.employeeId||slip._id||'—',
      department:(emp&&emp.department)||slip.department||'—',
      designation:slip.designation||'—',
      paygrade:slip.paygrade||'—',
      monthLabel:ml,
      basicSalary:slip.basicSalary||0,
      grossSalary:slip.grossSalary||slip.basicSalary||0,
      netPayable:slip.netPayable||0,
      presentDays:slip.presentDays||0,
      lateDays:slip.lateDays||0,
      lateAbsentEquivalent:slip.lateAbsentEquivalent||0,
      actualAbsentDays:slip.actualAbsentDays||((slip.effectiveAbsentDays||0)-(slip.lateAbsentEquivalent||0))||0,
      earnings:earnings,
      deductions:deductions,
      status:slip.status,
      paidOn:slip.paidOn,
      paidBy:slip.paidBy,
      id:(slip.employeeName||'payslip').replace(/\s+/g,'-')
    },filename:'Payslip-'+((slip.employeeName||'employee').replace(/\s+/g,'-'))+'-'+(slip.month||_payrollMonth)+'.pdf'});
  }
  const{jsPDF}=window.jspdf;
  const pdf=new jsPDF({unit:'mm',format:'a4'});
  const monthLabel=_payrollMonthLabel(slip.month||_payrollMonth);
  // Header band
  pdf.setFillColor(26,26,46);pdf.rect(0,0,210,30,'F');
  pdf.setTextColor(255);pdf.setFont('helvetica','bold');pdf.setFontSize(10);
  pdf.text('PAYSLIP · سلپ',14,12);
  pdf.setFontSize(16);pdf.text(slip.employeeName||'—',14,21);
  pdf.setFont('helvetica','normal');pdf.setFontSize(9);
  pdf.text(slip.designation||'',14,27);
  pdf.setFontSize(10);pdf.text(monthLabel,196,12,{align:'right'});
  pdf.text(`Grade ${slip.paygrade||'—'}`,196,21,{align:'right'});
  // Body
  pdf.setTextColor(0);pdf.setFont('helvetica','bold');pdf.setFontSize(10);
  pdf.text('EARNINGS · آمدنی',14,42);
  pdf.setFont('helvetica','normal');
  pdf.text('Basic Salary',14,49);
  pdf.text(_hrmFmtPKR(slip.basicSalary),196,49,{align:'right'});
  pdf.setFont('helvetica','bold');pdf.text('ATTENDANCE · حاضری',14,60);
  pdf.setFont('helvetica','normal');
  const att=`Present ${slip.presentDays||0}    Late ${slip.lateDays||0}    Late→Abs ${slip.lateAbsentEquivalent||0}    Absent ${slip.actualAbsentDays||0}`;
  pdf.text(att,14,67);
  pdf.setFont('helvetica','bold');pdf.text('DEDUCTIONS · کٹوتیاں',14,78);
  pdf.setFont('helvetica','normal');
  let yy=85;
  const ded=[
    ['Absent Deduction',slip.absentDeduction],
    ['Advance',slip.advanceDeduction],
    ['Loan',slip.loanDeduction],
    ['Other / Purchasing',(slip.otherDeductions||0)+(slip.purchasingDeduction||0)]
  ];
  ded.forEach(([lbl,v])=>{ pdf.text(lbl,14,yy);pdf.text('- '+_hrmFmtPKR(v),196,yy,{align:'right'});yy+=6; });
  // Net payable band
  pdf.setFillColor(230,239,233);pdf.rect(0,yy+4,210,18,'F');
  pdf.setFont('helvetica','bold');pdf.setFontSize(11);pdf.setTextColor(20,83,45);
  pdf.text('NET PAYABLE · صافی قابل ادائیگی',14,yy+15);
  pdf.setFontSize(16);
  pdf.text(_hrmFmtPKR(slip.netPayable),196,yy+15,{align:'right'});
  // Signature line
  pdf.setTextColor(0);pdf.setFont('helvetica','normal');pdf.setFontSize(9);
  pdf.text('Employee signature: __________________________',14,260);
  pdf.text('Date: __________________',150,260);
  pdf.save(`Payslip-${(slip.employeeName||'employee').replace(/\s+/g,'-')}-${slip.month||_payrollMonth}.pdf`);
};

function __pre_myLastPayslip(){
  if(!session)return null;
  const me=session.employee||(allEmployees.find(e=>e.username===session.u))||null;
  if(!me)return null;
  const mine=allPayslips.filter(s=>s.employeeId===me._id).sort((a,b)=>(b.month||'').localeCompare(a.month||''));
  return mine[0]||null;
}

function __pre_pendingPayrollMonths(lookbackMonths){
  lookbackMonths=lookbackMonths||3;
  const out=[];
  const today=new Date();
  for(let i=1;i<=lookbackMonths;i++){
    const d=new Date(today.getFullYear(),today.getMonth()-i,1);
    const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
    const run=_payrollRunFor(key);
    if(!run||run.status==='draft')out.push(key);
  }
  return out;
}

function __pre_populateOwnerPayrollKPI(){
  if(!session||session.role!=='owner')return;
  if(!payrollDataLoaded){
    // Background load + rerun once data lands
    if(typeof loadPayrollData==='function'){loadPayrollData().then(()=>_populateOwnerPayrollKPI());}
    return;
  }
  const pending=__pre_pendingPayrollMonths(3);
  const el=document.getElementById('owner-kpi-payroll');
  if(el)el.textContent=pending.length;
  // Banner: previous month not yet processed
  const alert=document.getElementById('owner-payroll-alert');
  if(!alert)return;
  const today=new Date();
  const prev=new Date(today.getFullYear(),today.getMonth()-1,1);
  const prevKey=`${prev.getFullYear()}-${String(prev.getMonth()+1).padStart(2,'0')}`;
  const prevRun=_payrollRunFor(prevKey);
  if(!prevRun||prevRun.status==='draft'){
    alert.innerHTML=`<div class="card" style="border-left:3px solid var(--accent-warning);background:var(--accent-warning-soft);padding:12px 14px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;cursor:pointer" onclick="window.showPage('hrm-payroll')">
      <div style="flex:1;min-width:0">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:.07em;color:var(--accent-warning);font-weight:700">📌 Payroll ready to process</div>
        <div style="font-size:15px;font-weight:600;margin-top:2px">${_payrollMonthLabel(prevKey)} payroll has not been processed yet.</div>
        <div style="font-size:13px;color:var(--muted);margin-top:2px">Tap to open the Payroll page and run it.</div>
      </div>
      <span style="font-size:19px;color:var(--muted)">›</span>
    </div>`;
  } else { alert.innerHTML=''; }
}

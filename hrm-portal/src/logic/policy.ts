// @ts-nocheck
import { payDayNum } from './employees'
/* Port of the policy definitions and the typed-value check of js/hrm.js (POLICY_DEFS, policyParse). Extracted from the original; tests/hrmPure.parity.test.ts compares them. */
export const POLICY_DEFS=[
  {key:'workingDaysPerMonth',label:'Working Days Per Month',desc:'Used for daily rate calculation: salary ÷ working days',type:'number',min:1,max:31,errorText:'Enter a whole number from 1 to 31',def:26},
  {key:'defaultShiftStart',label:'Default Shift Start',desc:'Used when an employee has no per-employee Shift Start',type:'time',def:'09:00'},
  {key:'defaultShiftEnd',label:'Default Shift End',desc:'Used when an employee has no per-employee Shift End',type:'time',def:'17:00'},
  {key:'lateGraceMinutes',label:'Late Grace Minutes',desc:'Punch-in after (Shift Start + grace) is marked late',type:'number',def:30},
  {key:'lateCountBeforeAbsent',label:'Lates Before Absent',desc:'How many lates collapse into one absent day. Read once Shift Templates are switched on; until then it is 3',type:'number',min:1,max:31,def:3},
  {key:'shiftTemplatesActive',label:'Shift Templates Active',desc:'When OFF, nothing changes: late is judged from the default shift and each person\'s own shift. When ON, department shift timings apply from the date below',type:'toggle',def:false},
  {key:'shiftTemplatesFrom',label:'Shift Templates From',desc:'The first day department shift timings apply. Leave blank to apply from the start once switched on',type:'date',blank:true,def:''},
  {key:'earlyLeaveCountBeforeAbsent',label:'Early Leaves Before Absent',desc:'How many early leaves make one absent day. Counted on its own, apart from lates and missing punch-outs. Used once Shift Templates are on',type:'number',min:1,max:31,def:3},
  {key:'missingOutCountBeforeAbsent',label:'Missing Punch-outs Before Absent',desc:'How many days with a punch in and no punch out make one absent day. Counted on its own. Used once Shift Templates are on',type:'number',min:1,max:31,def:3},
  {key:'earlyLeaveDeductFrom',label:'Early Leave Deductions Start On',desc:'Early leaves and missing punch-outs reduce pay only on or after this day. Leave blank to only report them (nothing is deducted). Planned start: 5 Jan 2027',type:'date',blank:true,def:''},
  {key:'earlyLeaveMaxMinutes',label:'Early Leave Cap (minutes)',desc:'The most minutes one early leave counts for. A day over this still counts as ONE early leave, the minutes are capped and the day is marked needs review (one wrong punch cannot inflate the report). 30 to 600',type:'number',min:30,max:600,def:120},
  // Shift timings Phase 3: overtime. Everything is OFF until overtimeActive is ON and overtimeFrom is set; it also needs Shift Templates Active.
  {key:'overtimeActive',label:'Overtime Active',desc:'When OFF, nobody earns overtime and every payslip is exactly as before. When ON (with Shift Templates on and a start date below), overtime on approved days is paid as its own line on the payslip',type:'toggle',def:false},
  {key:'overtimeFrom',label:'Overtime Starts On',desc:'Overtime is worked out and paid only for days on or after this date. Leave blank and no overtime is paid',type:'date',blank:true,def:''},
  {key:'otThresholdMinutes',label:'Overtime Threshold (minutes)',desc:'The last punch-out must be MORE than this long after the shift ends before any overtime counts (30 means 7:30 pm is nothing and 7:31 pm is overtime for a 7:00 pm shift)',type:'number',min:0,max:240,def:30},
  {key:'otCountFrom',label:'Count Overtime From',desc:'afterThreshold (the default) counts only the time after the threshold: 30 minutes after shift end is nothing and the 31st minute onward counts. shiftEnd counts the minutes from the shift end once the threshold is passed.',type:'select',options:['shiftEnd','afterThreshold'],optionLabels:{shiftEnd:'From the shift end',afterThreshold:'Only after the threshold'},def:'afterThreshold'},
  {key:'otRoundMinutes',label:'Round Overtime Down To (minutes)',desc:'Counted overtime is rounded DOWN to blocks of this many minutes (15 means 14 minutes counts as 0 and 31 as 30)',type:'number',min:1,max:60,def:15},
  {key:'otDailyCapMinutes',label:'Daily Overtime Cap (minutes)',desc:'No overtime is paid without approval, whatever the amount: Afnan, Ammar or Mustafa must approve it. A weekday never counts or pays more than this cap (enforced from 18 Dec 2026; 0 = no overtime counts)',type:'number',min:0,max:720,def:180},
  {key:'otOffDayCapMinutes',label:'Sunday and holiday overtime cap (minutes)',desc:'The same daily cap for a Sunday or a public holiday, counted from the first punch to the last punch (from 20 Dec 2026). Approval is still required; 0 = no overtime counts on those days',type:'number',min:0,max:720,def:360},
  {key:'otMultiplier',label:'Overtime Rate Multiplier',desc:'1 pays overtime at the person\'s own hourly rate. 1.5 or 2 pays more. Please confirm the overtime rate rules that apply to Groovy before switching overtime on, then set this',type:'number',decimal:true,step:0.05,min:0.5,max:5,def:1},
  {key:'otMinGrade',label:'No Overtime From Grade',desc:'People at this grade or higher do not earn overtime. People with no grade set cannot earn it either until a grade is set (they are listed below)',type:'select',options:['P1','P2','P3','P4','P5'],def:'P4'},
  {key:'lunchMinutes',label:'Lunch Minutes (overtime rate)',desc:'Taken off the shift length to get paid hours for the hourly rate when the person has no department shift. People in a department use that department\'s lunch minutes',type:'number',min:0,max:240,def:60},
  {key:'managerialExemptFromDeductions',label:'Higher Grades Exempt From Attendance Deductions',desc:'When ON, people at or above the grade above are not charged for lates, early leaves or missing punch-outs (absences still count). Not decided yet: OFF until it is. Used once Shift Templates are on',type:'toggle',def:false},
  // Leave management (Dec 2026, js/hrm-leave.js). Everything is OFF until leaveActive is ON. The yearly days are NOT legal numbers: 0 = not set, and the owners
  // must confirm each with the accountant before leave is switched on. A paid type whose days are 0 cannot be requested or approved.
  {key:'leaveActive',label:'Leave Active',desc:'When OFF, nothing changes: no leave can be entered and attendance and payroll are exactly as before. When ON (from the date below), approved leave is not an absence and costs no deduction; an absence with no request is taken from leave first (see Auto-Deduct below). There is no unpaid leave',type:'toggle',def:false},
  {key:'leaveFrom',label:'Leave Starts On',desc:'Leave counts only for days on or after this date. Leave blank to count from the start once switched on',type:'date',blank:true,def:''},
  {key:'leaveYearStart',label:'Leave Year Starts On',desc:'The day each leave year begins, as month and day (MM-DD). 01-01 = the calendar year. A leave year runs from this day to the day before the next one, and every yearly allowance below restarts on it. Changing it moves which days count against which year; no leave request is changed',type:'monthday',def:'01-01'},
  {key:'leaveDaysAnnual',label:'Annual Leave Days Per Year',desc:'TO BE CONFIRMED WITH THE ACCOUNTANT. Paid days per leave year. 0 = not set (annual leave then cannot be requested)',type:'number',min:0,max:366,def:0},
  {key:'leaveDaysCasual',label:'Casual Leave Days Per Year',desc:'TO BE CONFIRMED WITH THE ACCOUNTANT. Paid days per leave year. 0 = not set (casual leave then cannot be requested)',type:'number',min:0,max:366,def:0},
  {key:'leaveDaysSick',label:'Sick Leave Days Per Year',desc:'TO BE CONFIRMED WITH THE ACCOUNTANT. Paid days per leave year. 0 = not set (sick leave then cannot be requested)',type:'number',min:0,max:366,def:0},
  {key:'leaveAnnualAfterMonths',label:'Annual Leave Starts After (months)',desc:'Months of continuous service, counted from the join date, before Annual leave can be used. 0 = from day one. Casual and Sick leave are always from day one. A person with no join date on file counts as eligible',type:'number',min:0,max:36,errorText:'Enter a whole number from 0 to 36',def:12},
  {key:'leaveHalfDayValue',label:'A Half-Day Counts As (days)',desc:'What a half-day takes from the yearly days of its type: 0.5 (half a day) or 1 (a full day)',type:'select',options:['0.5','1'],def:'0.5'},
  {key:'leaveHalfDayMonthlyCap',label:'Half-Days A Month (per person)',desc:'The most half-day requests one person can have in one calendar month. A second one in the same month is refused. 0 = no half-days',type:'number',min:0,max:31,errorText:'Enter a whole number from 0 to 31',def:1},
  {key:'leaveAutoDeduct',label:'Auto-Deduct Absences From Leave',desc:'When ON (and leave is in force), a working day with no punch and no request takes 1 day from Annual, then Casual, instead of being docked from pay. When both are used up the day stays an absence. Sick leave is never taken automatically. Late and short days are never taken',type:'toggle',def:true},
  {key:'leaveApprovers',label:'Who Approves Leave',desc:'A comma-separated list: owners, and login names (for example owners,mustafa). They see the approvals. The Firestore rules let only afnan, ammar and mustafa save a decision or reverse an auto-deducted absence',type:'text',def:'owners,mustafa'},
  // Employee exit (Dec 2026, js/hrm-exit.js). Everything is OFF until exitActive is ON. The notice period is NOT a legal number: 0 = not set.
  {key:'exitActive',label:'Employee Exit Active',desc:'When OFF, nothing changes: no exit can be started and payroll, payslips and attendance are exactly as before. When ON, the Exits page under HRM tracks resignation, termination and end of contract with a clearance checklist, an audit trail, a final settlement (printed statement), a Close exit action that makes the person inactive, and a payroll guard that refuses payslips after the last working day',type:'toggle',def:false},
  {key:'exitNoticeDays',label:'Notice Days On Exit',desc:'TO BE CONFIRMED WITH THE ACCOUNTANT. Whole days between the day notice is given and the last working day. 0 = not set (no notice rule is applied). A shorter notice needs a written note on the exit',type:'number',min:0,max:365,def:0},
  {key:'absentDeductionFormula',label:'Absent Deduction Method',desc:'Formula for calculating absent-day deduction',type:'select',options:['salary_div_workingdays','fixed_amount'],def:'salary_div_workingdays'},
  {key:'autoIncrementActive',label:'Auto-Increment Active',desc:'When ON, system auto-applies paygrade increments on anniversaries',type:'toggle',def:false},
  {key:'lateCutoffActive',label:'Late Cutoff Active',desc:'When OFF, no one is ever marked late',type:'toggle',def:true},
  // Phase B: individual payroll. Dates are real YYYY-MM-DD days; pay days are whole numbers inside min..max.
  {key:'payrollStartDate',label:'Payroll Start Date',desc:'Nobody is asked for pay before this date (a person who joins later starts from their own join date)',type:'date',def:'2026-11-01'},
  {key:'attendanceCountsFrom',label:'Attendance Counts From',desc:'Absences are deducted only from this date. Leave blank to never deduct for absence (unpaid days are typed on the payslip)',type:'date',blank:true,def:''},
  {key:'payDayMonthly',label:'Pay Day — Monthly',desc:'Day of the NEXT month on which a monthly salary is paid (1–28)',type:'number',min:1,max:28,def:5},
  {key:'payDayFortnightlyFirst',label:'Pay Day — 15 days, first half',desc:'Day of the SAME month on which the 1st–15th is paid (15–28)',type:'number',min:15,max:28,def:15},
  {key:'payDayFortnightlySecond',label:'Pay Day — 15 days, second half',desc:'Day of the NEXT month on which the 16th–end is paid (1–28)',type:'number',min:1,max:28,def:5},
  {key:'payDayWeeklyWeekday',label:'Pay Day — Weekly',desc:'Weekday on which a week is paid, after its Sunday (0 = Sunday … 6 = Saturday; 2 = Tuesday)',type:'number',min:0,max:6,def:2},
  // Payslip deduction cap (Dec 2026, see the deduction cap in js/payroll-policy.js): advance + loan + purchases together never take more than this percent of one payslip's gross pay. OFF = payslips are not capped.
  {key:'deductionCapOn',label:'Deduction Cap Active',desc:'When ON, advance, loan and purchase deductions together never take more than the percent below of one payslip\'s gross pay, and what is cut is carried to the next payslip. When OFF, payslips are not capped. An owner can lift the cap on a single payslip',type:'toggle',def:true},
  {key:'deductionCapPct',label:'Deduction Cap (% of pay)',desc:'The most that advance, loan and purchases may take together, as a percent of one payslip\'s gross pay (pay after absence and late deductions, plus overtime). Whole number from 1 to 100. Used only while the cap is ON',type:'number',min:1,max:100,errorText:'Enter a whole number from 1 to 100',disabledWhen:'deductionCapOn',def:50}
];
export function policyParse(def,raw){
  if(def.type==='date'){
    const t=String(raw==null?'':raw).trim();
    if(t==='')return def.blank?{ok:true,value:''}:{ok:false,error:`${def.label} needs a date.`};
    if(isNaN(payDayNum(t)))return{ok:false,error:`${def.label}: "${t}" is not a real date (use YYYY-MM-DD).`};
    return{ok:true,value:t};
  }
  if(def.type==='number'){
    const n=Number(raw);
    if(def.decimal){
      // a decimal setting (the overtime multiplier): a number in range with at most two decimals
      const t=String(raw==null?'':raw).trim();
      if(t===''||!isFinite(n)||n<(def.min!=null?def.min:-Infinity)||n>(def.max!=null?def.max:Infinity)||Math.round(n*100)/100!==n)
        return{ok:false,error:`${def.label} must be a number from ${def.min} to ${def.max} with at most two decimals.`};
      return{ok:true,value:n};
    }
    if(def.min!=null||def.max!=null){
      const lo=def.min!=null?def.min:-Infinity,hi=def.max!=null?def.max:Infinity;
      if(String(raw==null?'':raw).trim()===''||!Number.isInteger(n)||n<lo||n>hi)return{ok:false,error:def.errorText||`${def.label} must be a whole number from ${def.min} to ${def.max}.`};
    }
    return{ok:true,value:n};
  }
  if(def.type==='monthday'){
    const t=String(raw==null?'':raw).trim();
    const m=/^(\d{2})-(\d{2})$/.exec(t);
    if(!m||+m[1]<1||+m[1]>12||+m[2]<1||+m[2]>new Date(Date.UTC(2024,+m[1],0)).getUTCDate())return{ok:false,error:`${def.label}: "${t}" is not a real month and day (use MM-DD, for example 04-01).`};
    return{ok:true,value:t};
  }
  if(def.type==='toggle')return{ok:true,value:raw==='true'};
  return{ok:true,value:raw};
}

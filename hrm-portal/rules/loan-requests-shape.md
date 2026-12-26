# loan_requests and loan_limits: document shapes

## loan_requests/{employeeId}  (one per worker, the doc id IS the employee id)
Worker creates it, HR approves or rejects it. Nothing a worker writes ever lands in `loans`.
Fields, all required unless marked optional (types as Firestore stores them):
- id: string (any, e.g. 'req-<employeeId>')
- employeeId: string, must equal the doc id
- employeeName: string, 0 to 80
- requestNote: string, optional, 0 to 300
- reason: string, 5 to 300
- startMonth, endMonth, paidVia, paidOn, notes: string, ''
- approvedBy: string, must be ''
- approvedAt: null (or absent)
- override: null (or absent)
- status: 'pending'
- remainingBalance: int, equals totalAmount
- paymentHistory: list, []
- eligibility: map, free shape
- requestedBy: string, the signed-in username (lowercase, the part before @groovy.op)
- requestedByName: string
- requestedAt: int, ms since epoch, within 5 minutes of server time
- createdVia: 'policy'
- calcInstallment: int > 0 (= monthlyDeduction, <= loan_limits.cap)
- calcMonths: int 1 to 60 (<= loan_limits.maxMonths); totalMonths: same value
- gradeAtApproval: 'P1'..'P5', equals loan_limits.grade
- principal: int > 0 (<= loan_limits.maxAmount)
- interestAmount: int >= 0, within 0.5 rupee of principal x loan_limits.interestPct / 100
- totalAmount: int = principal + interestAmount
- monthlyDeduction: int = calcInstallment
- basisAmount: int, equals loan_limits.basisAmount; basisKind: string
No other keys. The create is refused when the employee already has loanBalance above 0, is inactive, or loan_limits says ok:false.
Delete: the worker (own id) any time, owner or Mustafa any time. Update: owner or Mustafa only, pending to rejected, keys status, rejectedBy, rejectedAt (int), rejectReason.
Read: owner, Mustafa, Arfat, or the worker whose employeeId it is (list queries must filter on employeeId).

## loan_limits/{employeeId}  (written by owner or Mustafa, read by that worker)
employeeId (= doc id), grade ('P1'..'P5'), ok (bool), maxAmount (int), maxMonths (int 0..60), cap (int, max monthly installment), interestPct (number 0..100), basisAmount (int), basisKind (string), updatedAt (int ms), updatedBy (username). Nothing else.
Computed with the existing ppolLoanLimits. A person with no basis gets ok:false and zero limits. Limits must be refreshed after a salary or policy change; HR Approve re-checks anyway.

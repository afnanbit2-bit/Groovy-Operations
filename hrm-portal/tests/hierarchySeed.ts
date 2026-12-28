// Made-up company for the hierarchy tests. Invented names only; the pay-like fields exist to prove they never reach the worker copy.
import type { HierEmployee, Leads, Seat } from '@/logic/hierarchy'

type Row = HierEmployee & Record<string, unknown>
const p = (id: string, name: string, designation: string, department: string, reportsTo: string, office: string, extra: Record<string, unknown> = {}): Row => ({
  id, name, username: id, designation, department, reportsTo, office, status: 'active', basicSalary: 99999, paygrade: 'P3', cnic: '00000-0000000-0', phone: '0000-0000000', bankAccount: 'XX00', ...extra,
})

export const SEED_EMPLOYEES: Row[] = [
  p('own-a', 'Owner A', 'Co-founder', 'Management', '', '1'),
  p('own-b', 'Owner B', 'Co-founder', 'Management', '', '1'),
  p('mgr', 'Manager M', 'Manager', 'Management', 'own-a', '1'),
  p('cut-lead', 'Person C1', 'Cutting lead', 'Cutting', 'mgr', '2'),
  p('cut-2', 'Person C2', 'Cutter', 'Cutting', 'cut-lead', '2'),
  p('cut-3', 'Person C3', 'Cutter', 'Cutting', 'cut-lead', '2'),
  p('stitch-lead', 'Person S1', 'Stitching lead', 'Stitching', 'mgr', '2'),
  p('stitch-2', 'Person S2', 'Operator', 'Stitching', 'stitch-lead', '2'),
  p('sup-1', 'Person X1', 'Support', 'Customer Support', 'mgr', '3'),
  p('sup-2', 'Person X2', 'Support', 'Customer Support', 'mgr', '3'),
  p('sup-3', 'Person X3', 'Support', 'Customer Support', 'mgr', '3'),
  p('old-1', 'Person Old', 'Helper', 'Packing', '', ''), // an old document: none of the new fields
]
delete (SEED_EMPLOYEES[11] as Record<string, unknown>).reportsTo
delete (SEED_EMPLOYEES[11] as Record<string, unknown>).office

/** Customer Support has no entry: three equals reporting straight to the manager. */
export const SEED_LEADS: Leads = { Cutting: 'cut-lead', Stitching: 'stitch-lead' }

export const SEED_SEATS: Seat[] = [
  { id: 'seat-acct', title: 'Accountant', department: 'Finance', reportsTo: 'mgr', office: '3', state: 'vacant' },
  { id: 'seat-hr', title: 'HR', department: 'HR', reportsTo: 'mgr', office: '3', state: 'vacant' },
  { id: 'seat-undec', title: 'Undecided person', department: 'Packing', reportsTo: 'mgr', office: '1', state: 'undecided' },
  { id: 'partner-print', title: 'Printing partner', department: 'Partners', reportsTo: 'mgr', office: '', state: 'partner' },
  { id: 'partner-dtf', title: 'DTF partner', department: 'Partners', reportsTo: 'mgr', office: '', state: 'partner' },
  { id: 'partner-emb', title: 'Embroidery partner', department: 'Partners', reportsTo: 'mgr', office: '', state: 'partner' },
  { id: 'partner-state', title: 'State partner', department: 'Partners', reportsTo: 'mgr', office: '', state: 'partner' },
]

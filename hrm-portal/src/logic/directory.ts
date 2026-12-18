// Builds the public directory from what the signed-in person is ALLOWED to read:
//  - user_profiles: every signed-in user (firestore.rules:1742), the public face: name, title, department, about, photo, ask-me;
//  - employees: owner and manager only (and the own record), used only to ADD the stored grade and any `reportsTo`.
// A worker session therefore sees no grade and no hierarchy for other people; that is the rules, not a UI choice. No new
// public-profile collection exists (Ammar's rule); the plan's `org` projection is not built.
import type { EmployeeRecord, ProfileRecord, PublicPerson } from '@/data/types'
import { gradeNumber } from './grade'
import { sanitizeAsk, sanitizeBanner } from './profile'
import { isActiveEmployee } from './active'

export function profileToPublic(p: ProfileRecord, e?: EmployeeRecord | null): PublicPerson {
  return {
    id: p.uid,
    empId: e?.name || p.emp_id || '',
    username: p.username || e?.user_id || '',
    name: p.display_name || e?.employee_name || p.username || 'Unnamed',
    title: p.job_title || e?.designation || '',
    department: p.department || e?.department || '',
    grade: e ? gradeNumber(e.grade) : null,
    about: p.about || '',
    photoUrl: p.photo_url || '',
    banner: sanitizeBanner(p.banner),
    askMe: sanitizeAsk(p.ask_me),
    reportsTo: (e?.reports_to || p.reports_to || '').trim(),
  }
}

/** Joins profiles to employees by username (the link js/hrm.js:70 uses). Employees without a profile are listed too (owner/manager only). */
export function buildDirectory(profiles: ProfileRecord[], employees: EmployeeRecord[] | null): PublicPerson[] {
  const byUser = new Map<string, EmployeeRecord>()
  for (const e of employees || []) if (e.user_id) byUser.set(String(e.user_id).toLowerCase(), e)
  const used = new Set<string>()
  const out: PublicPerson[] = []
  for (const p of profiles) {
    const e = p.username ? byUser.get(p.username.toLowerCase()) : undefined
    if (e) used.add(e.name)
    if (e && !isActiveEmployee(e)) continue // an archived record's profile is not a current teammate
    out.push(profileToPublic(p, e))
  }
  for (const e of employees || []) {
    if (used.has(e.name) || !isActiveEmployee(e)) continue
    out.push({
      id: e.name,
      empId: e.name,
      username: e.user_id || '',
      name: e.employee_name || 'Unnamed',
      title: e.designation || '',
      department: e.department || '',
      grade: gradeNumber(e.grade),
      about: '',
      photoUrl: '',
      banner: null,
      askMe: [],
      reportsTo: (e.reports_to || '').trim(),
    })
  }
  return out
}

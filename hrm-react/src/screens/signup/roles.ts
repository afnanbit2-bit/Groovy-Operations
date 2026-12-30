// The roles netlify/functions/signup-admin.js accepts on approve. The list, the labels and the default are the portal's own (hrm-portal/src/api/signup.ts), kept there once.
import { DEFAULT_SIGNUP_ROLE, SIGNUP_ROLES, SIGNUP_ROLE_LABELS, type SignupRole } from '@hrm/api/signup'

export const APPROVE_ROLES = SIGNUP_ROLES.map((value) => ({ value, label: SIGNUP_ROLE_LABELS[value] }))
export type ApproveRole = SignupRole
export const DEFAULT_APPROVE_ROLE: ApproveRole = DEFAULT_SIGNUP_ROLE

// The roles netlify/functions/signup-admin.js accepts on approve: the keys of ROLE_TEMPLATES in netlify/lib/signup-core.js (worker, viewer, store, packing, fulfillment), default worker.
// The server rejects anything else ("That role cannot be given here."), so the dialog offers exactly these, with the server's labels. The server wants the lowercase key.
// (The portal's SignupRole type still says Worker/Supervisor/Manager until PR 263 lands; the key is cast where it is sent.)
export const APPROVE_ROLES = [
  { value: 'worker', label: 'Worker' },
  { value: 'viewer', label: 'Viewer' },
  { value: 'store', label: 'Store' },
  { value: 'packing', label: 'Packing' },
  { value: 'fulfillment', label: 'Fulfilment' },
] as const
export type ApproveRole = (typeof APPROVE_ROLES)[number]['value']
export const DEFAULT_APPROVE_ROLE: ApproveRole = 'worker'

// A worker's own request (leave, advance, loan) is refused by the server rules until HR's rules for it are published, even when the screen's switch is on.
// The screens cannot ask the rules beforehand, so the first refusal is remembered for this browser tab and login: the form is then replaced by an honest
// "not open yet" note instead of a form that fails again and again. Cleared when the tab closes; nothing is stored anywhere else.
import { useCallback, useState } from 'react'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'

export type RefusedKind = 'leave' | 'advance' | 'loan'
/** What the portal stores say for a rules refusal (isDenied): leave says "you do not have permission", advances and loans say "HR has not switched requests on for your login yet". */
export const isPermissionRefusal = (message: string): boolean => /do not have permission|not switched requests on/i.test(message)

export function useSendRefused(kind: RefusedKind): [boolean, (r: { ok: boolean; message: string }) => void] {
  const user = useVue(session.username)
  const key = `hrm-react-send-refused:${kind}:${user}`
  const [refused, setRefused] = useState(() => { try { return sessionStorage.getItem(key) === '1' } catch { return false } })
  const note = useCallback((r: { ok: boolean; message: string }) => {
    if (r.ok || !isPermissionRefusal(r.message)) return
    try { sessionStorage.setItem(key, '1') } catch { /* private mode: the note still shows for this visit */ }
    setRefused(true)
  }, [key])
  return [refused, note]
}

export const REFUSED_TEXT: Record<RefusedKind, string> = {
  leave: 'The server did not accept a leave request from your login. Sending your own leave request is not open yet. Ask HR to enter it for you.',
  advance: 'The server did not accept an advance request from your login. Sending your own request is not open yet. Ask HR to enter it for you.',
  loan: 'The server did not accept a loan request from your login. Sending your own request is not open yet. Ask HR to enter it for you.',
}

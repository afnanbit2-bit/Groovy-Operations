// ApproveDialog: the availability check is advisory. A rejected check shows a message and does NOT block Approve;
// a definite "taken" blocks it. The server re-validates on approve.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import ApproveDialog from '@/components/ApproveDialog.vue'

const q = (id: string) => document.querySelector(`[data-testid=${id}]`) as HTMLElement | null

async function open(availability: (u: string, id: string) => Promise<boolean>) {
  vi.useFakeTimers()
  const w = mount(ApproveDialog, { attachTo: document.body, props: { name: 'Sara Khan', requestId: 'SR-1', suggested: 'worker', availability } })
  const inp = document.getElementById('se-un') as HTMLInputElement
  inp.value = 'sara.khan'
  inp.dispatchEvent(new Event('input'))
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  return w
}
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = '' })

describe('ApproveDialog availability', () => {
  it('shows the error and keeps Approve enabled when the check rejects', async () => {
    const w = await open(() => Promise.reject(new Error('400')))
    expect(q('username-error')!.textContent).toBe('Could not check the username. Try again.')
    expect(q('username-ok')!.textContent).toBe('')
    expect((q('approve-confirm') as HTMLButtonElement).disabled).toBe(false)
    w.unmount()
  })
  it('disables Approve when the username is taken', async () => {
    const w = await open(() => Promise.resolve(false))
    expect(q('username-error')!.textContent).toBe('That username is taken')
    expect((q('approve-confirm') as HTMLButtonElement).disabled).toBe(true)
    w.unmount()
  })
  it('enables Approve and says available when free', async () => {
    const w = await open(() => Promise.resolve(true))
    expect(q('username-ok')!.textContent).toBe('Username is available.')
    expect((q('approve-confirm') as HTMLButtonElement).disabled).toBe(false)
    w.unmount()
  })
  it('keeps Approve disabled while the check is in flight', async () => {
    const w = await open(() => new Promise<boolean>(() => {}))
    expect((q('approve-confirm') as HTMLButtonElement).disabled).toBe(true)
    w.unmount()
  })
})

describe('ApproveDialog roles', () => {
  it('offers only the roles the server accepts, plain names, Worker default, sends the lowercase value', async () => {
    const w = await open(() => Promise.resolve(true))
    const sel = document.getElementById('se-arole') as HTMLSelectElement
    expect([...sel.options].map((o) => [o.value, o.textContent])).toEqual([['worker', 'Worker'], ['viewer', 'Viewer'], ['store', 'Store'], ['packing', 'Packing'], ['fulfillment', 'Fulfilment']])
    expect(sel.value).toBe('worker')
    ;(q('approve-confirm') as HTMLButtonElement).click()
    expect(w.emitted('approve')![0][0]).toEqual({ role: 'worker', username: 'sara.khan' })
    w.unmount()
  })
})

// The one door from the portal to the React kit (ui-kit/, served at /kit/). No library is added here: the portal loads the main app's own files from
// /js/ on this same site, so the flag lists, the off-switch, the time limits and the fall-back are those of js/kit-mount.js and nothing is copied.
// js/kit-mount.js is fetched only when a screen with a kit part is opened, and nothing more happens for a login the flag is not on.
// Those files are classic scripts: they read a few globals the main app's page has. `give()` puts exactly those on window.
import { onBeforeUnmount, ref } from 'vue'
import { getIdToken, useSession } from '@/auth/session'
import { FirestoreAdapter } from '@/data/firestoreAdapter'

export interface TickedRole { id: string; label: string }
export interface RolesArea { target(t: { employeeId: string; name: string } | null): void; ready(yes: boolean, why: string): void; done(username: string): void; again(): void; stop(): void }
export interface LeaverHost { exits(): Promise<Array<{ employeeId: string; name: string; status: string; statusLabel: string }>>; close(id: string): void; paint(): void }
interface KitWindow {
  session?: { u: string; role: string } | null
  kitEnabled?(key: string): boolean
  kitPrepare?(key: string): void
  kitMount?(host: HTMLElement, screen: string, props: Record<string, unknown>, fallback: () => void, key: string): Promise<boolean>
  kitUnmount?(host: HTMLElement): void
  rjlSignupArea?(host: HTMLElement, o: { onChange(l: TickedRole[]): void; approve(): void }): RolesArea
  rjlSetHost?(h: LeaverHost): void
  rjlLoad?(force: boolean): Promise<void>
  rjlLeaverBody?(): Record<string, unknown>
  rjlLeaverActions?(): Record<string, unknown>
  rjlAfterClose?(employeeId: string): Promise<{ text: string } | null>
}
const w = () => window as unknown as KitWindow & Record<string, unknown>
const LOAD_MS = 8000
export type KitKey = 'Roles:signup' | 'Roles:leaver'

const loads = new Map<string, Promise<void>>()
/** One /js/ file, once. A failed one is tried again the next time. */
function script(name: string): Promise<void> {
  const had = loads.get(name)
  if (had) return had
  const p = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    const end = (ok: boolean) => {
      clearTimeout(t)
      if (ok) return resolve()
      s.remove()
      loads.delete(name)
      reject(new Error(name + ' did not load'))
    }
    const t = setTimeout(() => end(false), LOAD_MS)
    s.src = `/js/${name}.js`
    s.onload = () => end(true)
    s.onerror = () => end(false)
    document.head.appendChild(s)
  })
  loads.set(name, p)
  return p
}

function give(who: ReturnType<typeof useSession>) {
  const g = w()
  g.qaCanLook = () => who.isQa.value
  g.auth = { currentUser: { getIdToken: () => getIdToken() } }
  g.db = null
  g.doc = (_db: unknown, col: string, id: string) => ({ col, id })
  // Only settings/kit_pilot is ever read through this (the kit's off-switch). A simulated session reads nothing, as everywhere in the portal.
  g.getDoc = async (r: { col: string; id: string }) => {
    const d = who.isDev.value ? null : await new FirestoreAdapter().get(r.col, r.id)
    return { exists: () => !!d, data: () => d }
  }
}
/** Is this kit part on for the signed-in login? Never throws; anything that does not load means no, and the portal's own screen stays as it is. */
export async function kitOn(key: KitKey): Promise<boolean> {
  try {
    const who = useSession()
    const u = who.username.value
    if (!who.signedIn.value || !u) return false
    await script('kit-mount')
    give(who)
    w().session = { u, role: who.role.value }
    if (!w().kitEnabled?.(key)) {
      w().session = null // so the kit's own early start (js/kit-mount.js kitWarm) does nothing here either
      return false
    }
    w().kitPrepare?.(key)
    for (const f of ['roles-core', 'roles-give', 'roles-page', 'roles-join-leave']) await script(f)
    return true
  } catch {
    return false
  }
}
export const kit = () => w()

/** `on` turns true once the flag is known to be on for this login; false for everybody else and while it is being asked. */
export function useKitPart(key: KitKey, start = true) {
  const on = ref(false)
  let gone = false
  onBeforeUnmount(() => (gone = true))
  if (start) void kitOn(key).then((v) => (on.value = v && !gone))
  return on
}

/** After an exit is closed and saved: the server ends the person's roles. Null = the flag is off, nothing was asked. Never rejects. */
export async function rolesAfterClose(employeeId: string): Promise<string | null> {
  if (!(await kitOn('Roles:leaver'))) return null
  const r = await w().rjlAfterClose?.(employeeId).catch(() => null)
  return r ? r.text : null
}

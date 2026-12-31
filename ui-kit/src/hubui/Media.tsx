import { useCallback, useEffect, useRef, useState } from 'react'
import { DownloadIcon, FileTextIcon, ImageIcon } from 'lucide-react'
import type { Att } from './data'

// Hub photos and files are PRIVATE: a message holds a reference (`hubmedia:...`), never a link. The screen asks `resolve` (js/hub-media.js, a link that works for
// 10 minutes) when the message is on screen. A picture that is already showing is left alone; if its link has run out when the browser needs it again, it asks once
// more by itself, and only a second failure shows "Photo unavailable. Tap to retry." Old-style web addresses (the sample messages) are shown as they are.

export type Resolve = (att: { url: string; gid: string; mid: string }, opts?: { fresh?: boolean; download?: boolean }) => Promise<{ url: string; expiresAt: number | null }>
export const isRef = (u: string) => typeof u === 'string' && u.startsWith('hubmedia:')
// iPhone pictures (HEIC/HEIF) that this browser could not convert on upload and cannot draw: shown as a calm download tile, never as a broken picture
export const isHeic = (a: { type?: string; name?: string }) => /^image\/(heic|heif)$/i.test(a.type || '') || /\.(heic|heif)$/i.test(a.name || '')

type S = { state: 'loading' | 'ready' | 'failed' | 'nopreview'; src: string }

export function MediaImg({ a, gid, mid, resolve }: { a: Att; gid: string; mid: string; resolve?: Resolve }) {
  const priv = isRef(a.url)
  const [s, setS] = useState<S>(() => ({ state: priv ? 'loading' : 'ready', src: priv ? '' : a.url }))
  const retried = useRef(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const load = useCallback((fresh: boolean) => {
    if (!resolve) { setS({ state: 'failed', src: '' }); return }
    setS((p) => (p.src ? p : { state: 'loading', src: '' }))
    resolve({ url: a.url, gid, mid }, { fresh }).then((r) => { if (alive.current) setS({ state: 'ready', src: r.url }) }, () => { if (alive.current) setS({ state: 'failed', src: '' }) })
  }, [a.url, gid, mid, resolve])
  useEffect(() => { if (priv) { retried.current = false; load(false) } }, [priv, load])
  if (s.state === 'nopreview') return <NoPreview a={a} gid={gid} mid={mid} resolve={resolve} />
  if (s.state === 'failed') {
    return <button type="button" data-testid="hub-att-unavailable" onClick={() => { retried.current = false; setS({ state: 'loading', src: '' }); load(true) }}
      className="flex min-h-24 w-full flex-col items-center justify-center gap-1 rounded-lg bg-muted px-3 py-4 text-center text-sm text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"><ImageIcon className="size-4" />Photo unavailable. Tap to retry.</button>
  }
  if (!s.src) return <div data-testid="hub-att-loading" aria-label="Loading photo" className="min-h-24 w-full animate-pulse rounded-lg bg-muted" />
  return <img src={s.src} alt={a.name} data-testid="hub-att-image" className="max-h-60 w-full rounded-lg bg-muted object-cover"
    onError={() => { if (isHeic(a)) { setS({ state: 'nopreview', src: '' }); return } if (!priv) return; if (!retried.current) { retried.current = true; load(true) } else setS({ state: 'failed', src: '' }) }} />
}

// A file that is not a picture (a PDF). A private one opens by asking for its link at the tap; the new tab is opened first so a phone does not block it.
export function FileRow({ a, gid, mid, resolve, kb }: { a: Att; gid: string; mid: string; resolve?: Resolve; kb: (n: number) => string }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(false)
  const body = (
    <>
      <span className="grid size-9 place-items-center rounded-md bg-muted">{/^image\//.test(a.type || '') ? <ImageIcon className="size-4" /> : <FileTextIcon className="size-4" />}</span>
      <span className="min-w-0 text-start"><span className="block truncate text-sm font-medium">{a.name}</span><span className="block text-xs text-muted-foreground">{err ? 'File unavailable. Tap to retry.' : busy ? 'Opening…' : a.size ? kb(a.size) : ''}</span></span>
    </>
  )
  if (!isRef(a.url)) return <div data-testid="hub-att-file" className="flex items-center gap-2.5 rounded-md bg-background/70 p-2">{body}</div>
  const open = () => {
    if (!resolve || busy) return
    setBusy(true); setErr(false)
    const w = window.open('', '_blank'); if (w) w.opener = null
    resolve({ url: a.url, gid, mid }, { fresh: true }).then((r) => { if (w) w.location.href = r.url; else window.location.href = r.url }, () => { w?.close(); setErr(true) }).finally(() => setBusy(false))
  }
  return <button type="button" data-testid="hub-att-file" onClick={open} className="flex items-center gap-2.5 rounded-md bg-background/70 p-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">{body}</button>
}

// "Photo saved. Preview not available in this browser." The picture is safe in the group; Download opens a fresh 10 minute link (private) or the stored address (old style).
function NoPreview({ a, gid, mid, resolve }: { a: Att; gid: string; mid: string; resolve?: Resolve }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(false)
  const go = () => {
    if (busy) return
    if (!isRef(a.url)) { window.open(a.url, '_blank', 'noopener'); return }
    if (!resolve) { setErr(true); return }
    setBusy(true); setErr(false)
    const w = window.open('', '_blank'); if (w) w.opener = null
    resolve({ url: a.url, gid, mid }, { fresh: true, download: true }).then((r) => { if (w) w.location.href = r.url; else window.location.href = r.url }, () => { w?.close(); setErr(true) }).finally(() => setBusy(false))
  }
  return (
    <div data-testid="hub-att-nopreview" className="flex min-h-24 w-full flex-col items-center justify-center gap-2 rounded-lg bg-muted px-3 py-4 text-center text-sm text-muted-foreground">
      <ImageIcon className="size-4" />
      <span>Photo saved. Preview not available in this browser.</span>
      <button type="button" data-testid="hub-att-download" onClick={go} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-background px-4 text-sm font-medium text-foreground ring-1 ring-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"><DownloadIcon className="size-4" />{busy ? 'Opening…' : 'Download'}</button>
      {err ? <span role="status" className="text-xs">Download unavailable. Try again.</span> : null}
    </div>
  )
}

import { Component, Suspense, lazy, type ComponentType, type ReactNode } from 'react'
import { NotAvailable } from './parts'
import type { InnerName } from './charts-inner'

// Where a chart is drawn. The recharts code is not in the kit script: it is a second script (kitcharts-[hash].js, named in /kit/manifest.json) that
// is fetched the first time a card has data to draw and a ChartSlot is mounted. A card with no data never mounts one, so a screen with no chart
// (the staff and helper views) and a card that says "Not available yet" cost nothing. One load serves every chart; a failed load is tried again
// the next time a chart is drawn, and the card says so instead of leaving a hole.
type Lib = { inner: Record<InnerName, ComponentType<never>> }
declare global { interface Window { GRVYKitCharts?: Lib } }

const LOAD_MS = 11000
let loading: Promise<Lib> | null = null
const NAME_OK = /^kitcharts-[A-Za-z0-9_-]+\.js$/

function loadCharts(): Promise<Lib> {
  if (loading) return loading
  if (typeof window !== 'undefined' && window.GRVYKitCharts) return (loading = Promise.resolve(window.GRVYKitCharts))
  const p = fetch('/kit/manifest.json', { cache: 'no-store' })
    .then((r) => { if (!r.ok) throw new Error('kit manifest ' + r.status); return r.json() })
    .then((m: { charts?: string }) => {
      if (!m || typeof m.charts !== 'string' || !NAME_OK.test(m.charts)) throw new Error('kit manifest has no charts script')
      return new Promise<Lib>((resolve, reject) => {
        let done = false
        const s = document.createElement('script')
        s.src = '/kit/' + m.charts
        s.setAttribute('data-kit', '1')
        const end = (ok: boolean) => {
          if (done) return
          done = true
          clearTimeout(timer)
          const lib = window.GRVYKitCharts
          if (ok && lib && lib.inner) resolve(lib)
          else { s.remove(); reject(new Error('the charts did not load')) }
        }
        const timer = setTimeout(() => end(false), LOAD_MS)
        s.onload = () => end(true)
        s.onerror = () => end(false)
        document.head.appendChild(s)
      })
    })
  loading = p
  p.catch(() => { if (loading === p) loading = null })
  return p
}

const lazies: Partial<Record<InnerName, ComponentType<Record<string, unknown>>>> = {}
function lazyOf(name: InnerName) {
  return (lazies[name] ||= lazy(() => loadCharts().then((lib) => ({ default: lib.inner[name] as ComponentType<Record<string, unknown>> }))))
}

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? <NotAvailable why="The chart could not be loaded just now. Reload the page to try again." /> : this.props.children }
}

/** Draws the chart `name` of charts-inner.tsx with `props`, in a box of `height` px while its script loads. */
export function ChartSlot({ name, height, props }: { name: InnerName; height: number; props: Record<string, unknown> }) {
  const Inner = lazyOf(name)
  return (
    <Guard>
      <Suspense fallback={<div aria-busy="true" data-testid="chart-loading" className="w-full animate-pulse rounded-lg bg-muted/50" style={{ height }} />}>
        <Inner {...props} />
      </Suspense>
    </Guard>
  )
}

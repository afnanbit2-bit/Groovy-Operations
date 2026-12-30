import type { createHubStore } from '@/logic/hub-data.js'

// What the Today screen is handed for orders. The real one is js/hub-orders-data.js (emulator only for now); the sample one is orders-demo.ts.
// The sample gives the board's RAW documents (OrdersData); the real one gives the summary document and the newer holds (OrdersLoad), which the screen turns into OrdersData with
// hubSummaryToData. Every rule (columns, due day, payment, views) lives in logic/hub-orders.js.
export type Hold = { order: string; reason: string; expectedDate: string; note: string; setBy: string; setAt: number }
export type OrdersData = {
  orders: { id: string; d: Record<string, unknown> }[]
  postex: { id: string; x: Record<string, unknown> }[]
  holds: Record<string, Hold>
  holidays: string[]
  stamps: { orderSyncMs: number | null; postexMs: number | null }
  now: number
  notice?: string          // calm text when the summary is missing or older than 12 hours ("Order data is out of date. ...")
  generatedAt?: number | null
  trimmed?: number
  from?: string            // the board's first day (settings/hub_today), else the 1st of the previous month
  older?: { n: number; atLeast?: boolean } | null   // open orders placed before it: a count, never the orders
}
export type OrdersLoad = { summary: Record<string, unknown> | null; overlay: Record<string, Hold>; now: number }
export type Line = { title: string; sku: string; qty: number }
export type ThreadBackend = Parameters<typeof createHubStore>[0]['backend']
export type OrdersSource = {
  load: (force?: boolean) => Promise<OrdersData | OrdersLoad>
  saveHold: (b: { id: string; doc: Hold }) => Promise<boolean>
  loadLines: (orderId: string) => Promise<Line[]>
  thread: (orderKey: string) => ThreadBackend | null
}

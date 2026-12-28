import type { createHubStore } from '@/logic/hub-data.js'

// What the Today screen is handed for orders. The real one is js/hub-orders-data.js (emulator only for now); the sample one is orders-demo.ts.
// Both give the RAW documents; every rule (columns, due day, payment, views) lives in logic/hub-orders.js.
export type Hold = { order: string; reason: string; expectedDate: string; note: string; setBy: string; setAt: number }
export type OrdersData = {
  orders: { id: string; d: Record<string, unknown> }[]
  postex: { id: string; x: Record<string, unknown> }[]
  holds: Record<string, Hold>
  holidays: string[]
  stamps: { orderSyncMs: number | null; postexMs: number | null }
  now: number
  cut?: boolean
}
export type Line = { title: string; sku: string; qty: number }
export type ThreadBackend = Parameters<typeof createHubStore>[0]['backend']
export type OrdersSource = {
  load: (force?: boolean) => Promise<OrdersData>
  saveHold: (b: { id: string; doc: Hold }) => Promise<boolean>
  loadLines: (orderId: string) => Promise<Line[]>
  thread: (orderKey: string) => ThreadBackend | null
}

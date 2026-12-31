import { createMemoryHub } from '@/logic/hub-data.js'
import type { OrdersData, OrdersSource, Hold } from './orders-types'

// The made-up orders of the SAMPLE Today (shown when no real source is handed in: the real site until the owners switch hub-db on). They go through the same
// logic as real orders (logic/hub-orders.js), so the sample proves the real rules. No customer names, phones or addresses; order numbers are invented.
export const SAMPLE_NOW = Date.UTC(2026, 11, 28, 10, 41)   // Mon 28 Dec 2026, 15:41 Karachi
const at = (d: number, h: number, m: number) => new Date(Date.UTC(2026, 11, d, h - 5, m)).toISOString()
type L = string[]
// Like the real synced document: main_item (first line: title, product_type, qty) + line_item_count, NOT the lines (the sheet reads those when it opens: LINES below).
const TYPES: [RegExp, string][] = [[/hoodie/i, 'Hoodies'], [/cargo/i, 'Pants'], [/tee/i, 'T-Shirts'], [/jacket/i, 'Outerwear']]
const typeOf = (t: string) => (TYPES.find(([re]) => re.test(t)) ?? [null, ''])[1]
const LINES: Record<string, { title: string; sku: string; qty: number }[]> = {}
const base = (n: number, created: string, lines: L, o: Record<string, unknown> = {}) => {
  const id = String(700000 + n)
  LINES[id] = lines.map((title, i) => ({ title, sku: 'DEMO-' + n + '-' + (i + 1), qty: 1 }))
  return { id, d: { order_number: n, name: '#' + n, created_at: created, financial_status: 'pending', cancelled_at: null, tags: [], exchange_of: '', fulfillments: [], payment_gateway_names: ['Cash on Delivery'], main_item: { title: lines[0], product_type: typeOf(lines[0]), qty: 1 }, line_item_count: lines.length, ...o } }
}
const paid = { financial_status: 'paid', payment_gateway_names: ['Shopify Payments'] }
const bank = { payment_gateway_names: ['Bank Deposit'] }
const ship = (company: string, status: string) => ({ fulfillments: [{ id: 'f' + company, status: 'success', tracking_company: company, tracking_number: 'T' + company, shipment_status: status, created_at: at(26, 14, 30), events: [] }] })

const ORDERS = [
  base(48190, at(26, 11, 0), ['Navy hoodie', 'White tee'], paid),
  base(48213, at(26, 10, 0), ['Black hoodie'], { confirmed: false }),
  base(48133, at(23, 10, 0), ['Grey cargo', 'Black hoodie']),
  base(48177, at(28, 9, 0), ['Grey cargo', 'Black tee']),
  base(48166, at(28, 10, 0), ['White tee'], { ...paid, confirmed: false }),
  base(48102, at(28, 8, 0), ['Olive jacket']),
  base(48140, at(28, 11, 0), ['Black tee', 'Navy tee'], paid),
  base(48151, at(26, 10, 0), ['Olive jacket', 'White tee']),
  base(48088, at(22, 9, 0), ['Navy hoodie'], paid),
  base(48072, at(22, 9, 0), ['Olive cargo']),
  base(47955, at(24, 10, 0), ['Black hoodie'], ship('Leopards', 'in_transit')),
  base(48045, at(24, 10, 0), ['Gift card sleeve']),
  base(48030, at(24, 10, 0), ['Navy hoodie', 'Grey tee'], { ...paid, ...ship('Leopards', 'in_transit') }),
  base(48012, at(24, 9, 0), ['Olive jacket'], ship('TCS', 'in_transit')),
  base(48060, at(24, 11, 0), ['Black tee'], ship('Bridge', 'in_transit')),   // Bridge: Shopify's word is not trusted, so no stage is shown
  base(48410, at(27, 12, 0), ['Black hoodie'], bank),
  base(48411, at(27, 15, 0), ['Grey tee'], bank),
]
const POSTEX = [{ id: 'PXSAMPLE1', x: { orderRefNumber: '#48045', status: 'Booked', statusCategory: 'in_transit', transactionDate: at(26, 11, 20), trackingNumber: 'PXSAMPLE1' } }]
const HOLDS: Record<string, Hold> = {
  '48151': { order: '48151', reason: 'Address or confirmation', expectedDate: '', note: 'needs one more call', setBy: 'sami', setAt: SAMPLE_NOW - 26 * 3600000 },
  '48088': { order: '48088', reason: 'Waiting stock', expectedDate: '2026-12-29', note: 'expected Tue', setBy: 'umair', setAt: SAMPLE_NOW - 30 * 3600000 },
  '48072': { order: '48072', reason: 'In production', expectedDate: '', note: 'back from QC Monday', setBy: 'umair', setAt: SAMPLE_NOW - 40 * 3600000 },
}
const CHAT: Record<string, [string, string][]> = {
  '48151': [['sami', 'Customer asked to wait. Okay to hold?'], ['umair', 'Yes, holding. Stock lands Tuesday.'], ['mustafa', 'Thanks both. I will update the shelf count after lunch.']],
}

export function sampleOrders(me: string): OrdersSource {
  let holds = { ...HOLDS }
  const hubs = new Map<string, ReturnType<typeof createMemoryHub>>()   // one tiny in-memory "server" per order, so a chat survives closing the sheet
  const data = (): OrdersData => ({ orders: ORDERS, postex: POSTEX, holds, holidays: [], stamps: { orderSyncMs: SAMPLE_NOW - 201 * 60000, postexMs: SAMPLE_NOW - 216 * 60000 }, now: SAMPLE_NOW, older: { n: 12, atLeast: true } })
  return {
    load: () => Promise.resolve(data()),
    saveHold: (b) => { holds = { ...holds, [b.id]: b.doc }; return Promise.resolve(true) },
    loadLines: (id) => Promise.resolve(LINES[id] ?? []),
    thread: (key) => {
      let h = hubs.get(key)
      if (!h) {
        h = createMemoryHub(); h.addGroup(key, key, [me])
        const list = CHAT[key] ?? []
        if (list.length) h.seed(key, list.map(([a, text], i) => ({ id: 's' + i, author: a, text, createdAtMs: Date.now() - (list.length - i) * 3600000 })))
        h.allAccess(me); hubs.set(key, h)
      }
      return h.backendFor(me)
    },
  }
}

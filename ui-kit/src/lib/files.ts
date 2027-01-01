export const fileSize = (n: number) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB')

/** The same rule as <input accept>: ".pdf", "application/pdf" or "image/*". A dropped file never went through the input, so it is checked here. */
export function accepts(file: { name: string; type: string }, accept?: string) {
  const list = (accept || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  if (!list.length) return true
  const name = file.name.toLowerCase(), type = (file.type || '').toLowerCase()
  return list.some(a => (a.startsWith('.') ? name.endsWith(a) : a.endsWith('/*') ? type.startsWith(a.slice(0, -1)) : type === a))
}

/** How far a point is outside a box, in px. 0 = inside. */
export function distance(x: number, y: number, r: { left: number; right: number; top: number; bottom: number }) {
  return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))
}

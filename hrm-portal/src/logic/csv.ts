// Client-side CSV for a report (Export CSV). Pure: the browser download is done by the view. Text cells that start with = + - @ are prefixed with
// a single quote so a spreadsheet never runs them as a formula (numbers are written raw, so a negative number stays a number).
export type Cell = string | number | null | undefined
export function csvCell(v: Cell): string {
  if (v == null) return ''
  let s = String(v)
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}
export function toCsv(header: string[], rows: Cell[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
export function csvFileName(title: string, day: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + day + '.csv'
}

// A tiny memo for the date helpers that run once per person per day (isDay, dow, _payDayNum, ...). The same few hundred "YYYY-MM-DD" strings come
// back millions of times at 2000 employees, and each call built a Date, called toISOString and ran a regex. The functions are pure, so remembering
// their answer for an input changes nothing but the time taken. The table is dropped when it grows past MEMO_CAP, so odd inputs cannot fill memory.
export const MEMO_CAP = 4096
export function memoBy<K, R>(f: (k: K) => R): (k: K) => R {
  let m = new Map<K, R>()
  return (k: K): R => {
    const hit = m.get(k)
    if (hit !== undefined || m.has(k)) return hit as R
    const r = f(k)
    if (m.size >= MEMO_CAP) m = new Map<K, R>()
    m.set(k, r)
    return r
  }
}

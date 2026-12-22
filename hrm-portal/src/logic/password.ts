// New-password policy. Port of js/auth.js `authCheckNewPassword` (auth plan A0, Dec 2026): 12+ characters with at least 3 of 4 character types,
// paste allowed, plus the checks below. Returns null when fine, else a short message. The main app holds a second copy in
// netlify/functions/admin-reset-password.js and a table test (tests/auth-password-policy.test.js); tests/password.parity.test.ts
// runs this port and the original on the same inputs. Firebase still has the last word (auth/weak-password).
export interface PasswordCtx {
  username?: string
  name?: string
}

const BAD = ['password1234','password12345','passw0rd1234','123456789012','1234567890123','12345678901234','111111111111','000000000000','qwertyuiop12','qwertyuiopas','qwertyuiop123','qwertyuiopasdf','asdfghjkl123','asdfghjklqwe','zxcvbnm12345','1q2w3e4r5t6y','1qaz2wsx3edc','qazwsxedcrfv','abcdefghijkl','abcdefg12345','abc123abc123','iloveyou1234','letmein12345','welcome12345','administrator','adminadmin12','admin1234567','changeme1234','trustno1trustno1','monkey123456','dragon123456','football1234','baseball1234','master123456','sunshine1234','princess1234','whatever1234','shadow123456','superman1234','pakistan1234','pakistan12345','karachi12345','lahore123456','islamabad123','bismillah1234','allahuakbar12','muhammad1234','groovy123456','groovy1234567','groovyops1234','groovyops12345','groovy@123456','groovy#123456','groovyoperations']

export function checkNewPassword(password: unknown, ctx?: PasswordCtx): string | null {
  const p = typeof password === 'string' ? password : ''
  const c = ctx || {}
  if (p.length < 12) return 'Use at least 12 characters.'
  const low = p.toLowerCase()
  if (BAD.some((b) => low.indexOf(b) >= 0)) return 'That password is too common. Pick something less guessable.'
  if (/^groovy\d*$/.test(low.replace(/[^a-z0-9]/g, ''))) return 'Do not use the company name with numbers.'
  const squeeze = (s: unknown) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const flat = squeeze(p)
  const un = squeeze(c.username)
  const nm = squeeze(c.name)
  if (un.length >= 3 && flat.indexOf(un) >= 0) return 'Do not include your username in the password.'
  if (nm.length >= 3 && flat.indexOf(nm) >= 0) return 'Do not include your name in the password.'
  if (/^(.)\1+$/.test(p)) return 'Do not repeat one character.'
  // a short unit (1 to 3 characters) repeated across the whole password
  for (let n = 2; n <= 3; n++) {
    if (p.length % n === 0 && p === p.slice(0, n).repeat(p.length / n)) return 'Do not repeat a short pattern.'
  }
  // simple sequences: every step is +1 (or every step is -1), digits wrap 9 to 0
  const stepOf = (a: string, b: string) => {
    const da = /\d/.test(a)
    const db = /\d/.test(b)
    if (da && db) {
      const d = (b.charCodeAt(0) - a.charCodeAt(0) + 10) % 10
      return d === 1 ? 1 : d === 9 ? -1 : 0
    }
    if (!da && !db) {
      const d = b.toLowerCase().charCodeAt(0) - a.toLowerCase().charCodeAt(0)
      return d === 1 || d === -1 ? d : 0
    }
    return 0
  }
  const s0 = stepOf(p[0], p[1])
  if (s0 !== 0) {
    let seq = true
    for (let i = 1; i < p.length - 1; i++) {
      if (stepOf(p[i], p[i + 1]) !== s0) {
        seq = false
        break
      }
    }
    if (seq) return 'Do not use a simple sequence like 123456 or abcdef.'
  }
  // character classes: at least 3 of capital, small, number, symbol (any non-alphanumeric). Checked last so every older message stays first.
  const k = (/[A-Z]/.test(p) ? 1 : 0) + (/[a-z]/.test(p) ? 1 : 0) + (/[0-9]/.test(p) ? 1 : 0) + (/[^A-Za-z0-9]/.test(p) ? 1 : 0)
  if (k < 3) return 'Use at least 3 of: capital letter, small letter, number, symbol.'
  return null
}

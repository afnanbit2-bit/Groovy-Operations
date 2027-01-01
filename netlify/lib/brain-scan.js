'use strict';
// The Operating Brain secrets scan (CommonJS so the upload function can bundle it; tools/brain/scan.mjs re-exports it). The page is built from code names and file names only, so nothing below should
// ever match. If something does, the build fails and nothing is uploaded. Used by make.mjs and by tests/brain.test.js.
// The one thing allowed through: a login handle on the app's own login domain (a doc heading names the QA login; no
// password is ever part of it). Any other e-mail address fails.
const PATTERNS = [
  ['google api key', /AIza[0-9A-Za-z_-]{20,}/],
  ['private key', /private_key|BEGIN [A-Z ]*PRIVATE KEY/],
  ['secret key', /\bsk-[A-Za-z0-9]{20,}/],
  ['github token', /\b(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/],
  ['shopify token', /shp(?:at|ss|ca|pa)_[0-9a-f]{20,}/],
  ['slack token', /xox[bpas]-[A-Za-z0-9-]{10,}/],
  ['bearer token', /[Bb]earer [A-Za-z0-9._-]{30,}/],
  ['password value', /[Pp]assword["']?\s*[:=]\s*["'][^"'\s]{6,}["']/],
  ['cnic', /\b\d{5}-\d{7}-\d\b/],
  ['phone number', /(?<![\d.])(?:\+92|0092|0)3\d{2}[- ]?\d{7}(?!\d)/],
  ['home folder path', /\/Users\/[A-Za-z0-9._-]+\/|\/home\/[a-z][a-z0-9_-]+\/|[A-Z]:\\\\Users\\\\/],
]
// the last label must be letters, so a package name like vue@3.5.47 is not an address
const EMAIL = /[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})(?![A-Za-z0-9-])/g
function scan(text) {
  const found = []
  for (const [name, re] of PATTERNS) {
    const m = re.exec(text)
    if (m) found.push({ kind: name, at: m.index })
  }
  for (const m of text.matchAll(EMAIL)) if (m[1].toLowerCase() !== 'groovy.op') found.push({ kind: 'e-mail address', at: m.index })
  return found
}
module.exports = { scan }

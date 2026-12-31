// The secrets scan lives in netlify/lib/brain-scan.js so the upload function runs the very same check. See there.
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
export const { scan } = require('../../netlify/lib/brain-scan.js')

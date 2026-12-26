// PostCSS plugin: makes the kit's stylesheet safe to load next to the legacy app's global CSS.
//  1. every selector is prefixed with .grvy-kit (:root, html, body and :host become .grvy-kit itself);
//  2. @layer wrappers are flattened (an unlayered legacy rule beats ANY layered rule whatever its specificity, so the kit's
//     rules must be unlayered and win on their own scoped specificity instead);
//  3. @layer ordering statements are dropped;
//  4. @keyframes are renamed grvy-kit-<name> (keyframe names are global), and the animation values that use them follow.
// Plain PostCSS API, no extra package. The check that nothing escaped is scripts/check-scope.mjs.
const SCOPE = '.grvy-kit'
const ROOTISH = /^(:root|html|body|:host)$/

function scopeSelector(sel) {
  const s = sel.trim()
  if (!s) return s
  if (s.startsWith(SCOPE)) return s
  if (ROOTISH.test(s)) return SCOPE
  return SCOPE + ' ' + s.replace(/^(:root|html|body|:host)\s+/, '')
}

export default function scopeCss() {
  return {
    postcssPlugin: 'grvy-scope-css',
    OnceExit(root) {
      root.walkAtRules('layer', (at) => {
        if (!at.nodes) { at.remove(); return }          // "@layer a, b;" ordering line
        at.replaceWith(at.nodes)                          // flatten the block, keep source order
      })
      const renamed = []
      root.walkAtRules(/keyframes$/i, (kf) => { renamed.push(kf.params); kf.params = 'grvy-kit-' + kf.params })
      root.walkDecls(/^(animation|animation-name|--animate-.*)$/, (d) => {
        renamed.forEach((n) => { d.value = d.value.replace(new RegExp('(^|[\\s,])' + n + '(?=$|[\\s,])', 'g'), '$1grvy-kit-' + n) })
      })
      root.walkRules((rule) => {
        const p = rule.parent
        if (p && p.type === 'atrule' && /keyframes$/i.test(p.name)) return   // 0%, 100% ...
        const out = []
        rule.selectors.forEach((s) => { const x = scopeSelector(s); if (out.indexOf(x) < 0) out.push(x) })
        rule.selectors = out
      })
    },
  }
}
scopeCss.postcss = true

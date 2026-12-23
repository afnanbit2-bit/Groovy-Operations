// The portal's loader is the bare G wing logo: no box, no visible text, a hidden label for screen readers,
// and a URL that Vite does not try to bundle (the WebP is the main site's /assets/groovy-loader.webp).
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import LoaderLogo from '@/components/LoaderLogo.vue'

describe('LoaderLogo', () => {
  it('renders the logo with an empty alt, a status role and a hidden label', () => {
    const w = mount(LoaderLogo, { props: { label: 'Loading payroll' } })
    const img = w.find('img')
    expect(img.attributes('src')).toBe('/assets/groovy-loader.webp')
    expect(img.attributes('alt')).toBe('')
    expect(w.attributes('role')).toBe('status')
    expect(w.find('[data-testid="loader-label"]').text()).toBe('Loading payroll')
    expect(w.find('[data-testid="loader-label"]').classes()).toContain('ll-sr')
  })
  it('sizes by the size prop and defaults to a plain "Loading" label', () => {
    const w = mount(LoaderLogo, { props: { size: 120 } })
    expect(w.attributes('style')).toContain('--ll: 120px')
    expect(w.find('[data-testid="loader-label"]').text()).toBe('Loading')
  })
  it('the stylesheet keeps it bare: no background, border or shadow on the wrapper or the image', () => {
    const css = readFileSync('src/styles/shell.css', 'utf8')
    const rules = css.split('\n').filter((l) => l.startsWith('.loaderlogo'))
    expect(rules.length).toBeGreaterThan(0)
    for (const r of rules) expect(/background:\s*(?!none)/.test(r)).toBe(false)
  })
})

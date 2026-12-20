import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import PAvatar from '@/components/PAvatar.vue'

describe('PAvatar photo url', () => {
  it('a quote or bracket in the url cannot end the css url early; a normal url is unchanged', () => {
    const evil = "https://res.cloudinary.com/x/a.jpg');background:url(https://evil.example/p.png"
    const w = mount(PAvatar, { props: { name: 'A B', photo: evil } })
    const style = (w.element as HTMLElement).getAttribute('style') || ''
    expect(style).not.toContain("');")
    expect(style).toContain('%27')
    const ok = 'https://res.cloudinary.com/demo/image/upload/v1/a%20b.jpg'
    expect((mount(PAvatar, { props: { name: 'A B', photo: ok } }).element as HTMLElement).getAttribute('style')).toContain(ok)
  })
})

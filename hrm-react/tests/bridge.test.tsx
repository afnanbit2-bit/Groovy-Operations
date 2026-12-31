// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest'
import { act, StrictMode, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { computed, ref, reactive } from '@vue/reactivity'
import { createPinia, defineStore, setActivePinia } from 'pinia'
import { ref as vueRef } from 'vue'
import { useVue, useStore, useStoreState } from '~/bridge'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  setActivePinia(createPinia())
})

const subs = (r: unknown) => {
  // @vue/reactivity 3.5: a ref's dep keeps a linked list of subscribers; `subs` is the tail, undefined when nobody subscribes.
  const dep = (r as { dep?: { subs?: unknown } }).dep
  return dep?.subs ? 1 : 0
}

describe('useVue', () => {
  it('re-renders when a ref changes', async () => {
    const n = ref(1)
    let renders = 0
    const C = () => { renders++; return createElement('p', null, 'n=' + useVue(n)) }
    await act(async () => root.render(createElement(C)))
    expect(host.textContent).toBe('n=1')
    await act(async () => { n.value = 2 })
    expect(host.textContent).toBe('n=2')
    expect(renders).toBeGreaterThanOrEqual(2)
  })

  it('follows a computed', async () => {
    const a = ref(2)
    const double = computed(() => a.value * 2)
    const C = () => createElement('p', null, String(useVue(double)))
    await act(async () => root.render(createElement(C)))
    await act(async () => { a.value = 5 })
    expect(host.textContent).toBe('10')
  })

  it('a deep change inside an array re-renders only with deep: true', async () => {
    const list = ref<string[]>(['a'])
    const Shallow = () => createElement('p', { id: 's' }, useVue(list).join(','))
    const Deep = () => createElement('p', { id: 'd' }, useVue(list, { deep: true }).join(','))
    await act(async () => root.render(createElement('div', null, createElement(Shallow), createElement(Deep))))
    await act(async () => { list.value.push('b') })
    expect(host.querySelector('#d')!.textContent).toBe('a,b')
    // the shallow one is not told (same array identity); it shows the live value on its next render only
    expect(host.querySelector('#s')!.textContent).toBe('a')
  })

  it('unmount stops the watcher: no more getter runs, no subscriber left on the ref', async () => {
    const n = ref(0)
    let getterRuns = 0
    const getter = () => { getterRuns++; return n.value }
    const C = () => createElement('p', null, String(useVue(getter)))
    await act(async () => root.render(createElement(C)))
    expect(subs(n)).toBe(1)
    await act(async () => { n.value = 1 })
    await act(async () => root.unmount())
    expect(subs(n)).toBe(0)
    const before = getterRuns
    n.value = 2
    n.value = 3
    expect(getterRuns).toBe(before)
  })

  it('does not leak across many mounts and unmounts (StrictMode double-subscribes too)', async () => {
    const n = ref(0)
    for (let i = 0; i < 100; i++) {
      const h = document.createElement('div')
      const r = createRoot(h)
      await act(async () => r.render(createElement(StrictMode, null, createElement(() => createElement('i', null, String(useVue(n)))))))
      await act(async () => r.unmount())
    }
    expect(subs(n)).toBe(0)
    await act(async () => root.render(createElement(() => createElement('i', null, String(useVue(n))))))
    expect(subs(n)).toBe(1)
    await act(async () => root.unmount())
    expect(subs(n)).toBe(0)
  })

  it('works with refs made by the `vue` package (the one hrm-portal stores use): one reactivity instance', async () => {
    const n = vueRef(7)
    const C = () => createElement('p', null, String(useVue(n)))
    await act(async () => root.render(createElement(C)))
    await act(async () => { n.value = 8 })
    expect(host.textContent).toBe('8')
  })
})

describe('Pinia stores through the bridge', () => {
  const useCounter = defineStore('counter', () => {
    const count = ref(0)
    const items = reactive<string[]>([])
    const label = computed(() => 'count ' + count.value)
    function inc() { count.value++ }
    function add(s: string) { items.push(s) }
    return { count, items, label, inc, add }
  })

  it('store change re-renders; actions are called directly', async () => {
    const C = () => {
      const label = useStoreState(useCounter, (s) => s.label)
      const store = useStore(useCounter)
      return createElement('button', { onClick: () => store.inc() }, label)
    }
    await act(async () => root.render(createElement(C)))
    expect(host.textContent).toBe('count 0')
    await act(async () => { host.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(host.textContent).toBe('count 1')
    await act(async () => { useCounter().inc() }) // from outside React
    expect(host.textContent).toBe('count 2')
  })

  it('an inline selector sees the latest closure, and a derived array re-renders on a nested change', async () => {
    let suffix = '!'
    const C = () => createElement('p', null, useStoreState(useCounter, (s) => s.items.map((x) => x + suffix).join(',')))
    await act(async () => root.render(createElement(C)))
    await act(async () => { useCounter().add('a') })
    expect(host.textContent).toBe('a!')
    suffix = '?'
    await act(async () => { useCounter().add('b') })
    expect(host.textContent).toBe('a?,b?')
  })

  it('unmount stops watching the store', async () => {
    let runs = 0
    const C = () => createElement('p', null, String(useStoreState(useCounter, (s) => { runs++; return s.count })))
    await act(async () => root.render(createElement(C)))
    await act(async () => root.unmount())
    const before = runs
    useCounter().inc()
    useCounter().inc()
    expect(runs).toBe(before)
  })
})

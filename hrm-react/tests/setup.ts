import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
afterEach(() => { cleanup(); sessionStorage.clear() })
// jsdom has no PointerEvent; base-ui's Switch dispatches one on click.
if (typeof window !== 'undefined' && !('PointerEvent' in window)) (window as unknown as Record<string, unknown>).PointerEvent = MouseEvent

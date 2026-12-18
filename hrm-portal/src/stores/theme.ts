import { defineStore } from 'pinia'

export type Theme = 'dark' | 'light'
// Same key and same meaning as the main app (js/auth.js, index.html): 'dark' | 'light', absent = follow the system.
export const THEME_KEY = 'groovy-theme'

function current(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
}

export const useThemeStore = defineStore('theme', {
  state: () => ({ theme: current() as Theme }),
  actions: {
    set(t: Theme) {
      this.theme = t
      document.documentElement.setAttribute('data-theme', t)
      try {
        localStorage.setItem(THEME_KEY, t)
      } catch {
        /* storage blocked: the choice lasts for this page only */
      }
    },
    toggle() {
      this.set(this.theme === 'dark' ? 'light' : 'dark')
    },
  },
})

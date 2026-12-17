import { createRouter, createWebHistory, type RouterHistory } from 'vue-router'
import Home from '@/views/Home.vue'
import Stub from '@/views/Stub.vue'
import { findItem, itemAllowed, HOME_ID } from '@/nav'
import { useSession } from '@/auth/session'

// History mode under /hrm/ (Vite base). Netlify serves /hrm/index.html for any /hrm/* path
// (netlify.toml redirect, above the main app's catch-all), so deep links and refreshes work.
export function makeRouter(history: RouterHistory = createWebHistory(import.meta.env.BASE_URL)) {
  const router = createRouter({
    history,
    routes: [
      { path: '/', redirect: '/home' },
      { path: '/home', name: 'home', component: Home },
      { path: '/:id', name: 'screen', component: Stub },
    ],
  })
  // Role filter for deep links. The nav already hides what a role may not see; this stops a typed URL
  // opening a screen the nav hides. Display logic only, the rules remain the real fence.
  router.beforeEach((to) => {
    if (to.name !== 'screen') return true
    const item = findItem(String(to.params.id))
    if (!item) return true // unknown id: the Stub says "not found"
    const { role } = useSession()
    if (!itemAllowed(item, role.value)) return { path: '/' + HOME_ID, replace: true }
    return true
  })
  return router
}

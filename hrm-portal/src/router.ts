import { createRouter, createWebHistory, type RouterHistory } from 'vue-router'
import Home from '@/views/Home.vue'
import Stub from '@/views/Stub.vue'
import MyProfile from '@/views/MyProfile.vue'
import MyTeam from '@/views/MyTeam.vue'
import PublicProfile from '@/views/PublicProfile.vue'
import SignupRequests from '@/views/SignupRequests.vue'
import SignupRequest from '@/views/SignupRequest.vue'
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
      // Phase 1 screens. `navId` ties a route to its sidebar entry (title, highlight and the role filter below).
      { path: '/my-profile', name: 'my-profile', component: MyProfile, meta: { navId: 'my-profile' } },
      { path: '/my-team', name: 'my-team', component: MyTeam, meta: { navId: 'my-team', fullBleed: true } },
      { path: '/public-profile/:pid', name: 'public-profile', component: PublicProfile, meta: { navId: 'my-team', title: 'Public profile' } },
      { path: '/signup-requests', name: 'signup-requests', component: SignupRequests, meta: { navId: 'signup-requests' } },
      { path: '/signup-request/:rid', name: 'signup-request', component: SignupRequest, meta: { navId: 'signup-requests', title: 'Sign-up Request' } },
      // Everything not built yet keeps the "Not built yet" stub.
      { path: '/:id', name: 'screen', component: Stub },
    ],
  })
  // Role filter for deep links. The nav already hides what a role may not see; this stops a typed URL
  // opening a screen the nav hides. Display logic only, the rules remain the real fence.
  router.beforeEach((to) => {
    const navId = (to.meta.navId as string | undefined) ?? (to.name === 'screen' ? String(to.params.id) : undefined)
    if (!navId) return true
    const item = findItem(navId)
    if (!item) return true // unknown id: the Stub says "not found"
    const { role } = useSession()
    if (!itemAllowed(item, role.value)) return { path: '/' + HOME_ID, replace: true }
    return true
  })
  return router
}

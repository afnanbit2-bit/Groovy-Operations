<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from './Icon.vue'
import ProfileChip from './ProfileChip.vue'
import ExitFade from './ExitFade.vue'
import GradeSprite from './GradeSprite.vue'
import { installGradeTip } from './gradeTip'
import { useMeStore } from '@/stores/me'
import { useNotificationsStore } from '@/stores/notifications'
import { useSession } from '@/auth/session'
import { READ_ONLY_TEXT } from '@/data/readOnly'
import { goToMainApp } from '@/auth/leave'
import { useIsPhone, toastText } from '@/composables'
import { findItem, firstItem, groupsFor, itemLabel, visibleWorkspaces, WORKSPACES, HOME_ID } from '@/nav'

const route = useRoute()
const router = useRouter()
const session = useSession()
const phone = useIsPhone()

const chipOpen = ref(false)
const swOpen = ref(false)
const drawer = ref(false)

const currentId = computed(() => (route.meta.navId as string | undefined) ?? (route.name === 'screen' ? String(route.params.id) : HOME_ID))
const current = computed(() => findItem(currentId.value))
const wsId = computed(() => current.value?.ws ?? 'people')
const ws = computed(() => WORKSPACES.find((w) => w.id === wsId.value) ?? WORKSPACES[0])
const title = computed(() => (route.meta.title as string | undefined) ?? (session.role.value === 'worker' ? current.value?.workerLabel : undefined) ?? current.value?.title ?? 'Page not found')
const fullBleed = computed(() => route.meta.fullBleed === true)
const role = computed(() => session.role.value)
const me = useMeStore()
const notes = useNotificationsStore()
const spaces = computed(() => visibleWorkspaces(role.value, me.grade))
const groups = computed(() => groupsFor(wsId.value, role.value, me.grade))
const hasUnread = computed(() => notes.unread.length > 0)

function closeMenus() {
  chipOpen.value = false
  swOpen.value = false
}
function toggleChip() {
  chipOpen.value = !chipOpen.value
  swOpen.value = false
}
function toggleSw() {
  swOpen.value = !swOpen.value
  chipOpen.value = false
}
function openWs(id: string) {
  closeMenus()
  const it = firstItem(id, role.value, me.grade)
  if (it) void router.push('/' + it.id)
}
function leave() {
  closeMenus()
  goToMainApp()
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    closeMenus()
    drawer.value = false
  }
}
let removeTip: (() => void) | null = null
onMounted(() => {
  document.addEventListener('click', closeMenus)
  document.addEventListener('keydown', onKey)
  removeTip = installGradeTip()
  void me.load() // own employee + profile, for the grade chip (own documents only)
  void notes.load() // the bell's dot: only what is addressed to this person
})
onBeforeUnmount(() => {
  document.removeEventListener('click', closeMenus)
  document.removeEventListener('keydown', onKey)
  removeTip?.()
})
watch(() => route.fullPath, () => {
  closeMenus()
  drawer.value = false
})
// A role switch (simulation) or a late claim can leave the person on a screen the new role may not see.
watch(role, () => {
  const it = current.value
  if (it && (route.name === 'screen' || route.meta.navId) && !groupsFor(it.ws, role.value, me.grade ?? (it.managerMinGrade ? 99 : null)).some((g) => g.items.some((i) => i.id === it.id))) {
    void router.replace('/' + HOME_ID)
  }
})
</script>

<template>
  <div class="app" :class="{ phone, drawer }" data-testid="shell">
    <header v-if="phone" class="tb">
      <button class="ib" type="button" aria-label="Open menu" data-testid="menu-btn" @click.stop="drawer = !drawer"><Icon name="menu" :size="18" /></button>
      <span class="ttl">HRM<span class="crumb"> / {{ title }}</span></span>
      <router-link class="ib" to="/notifications" aria-label="Notifications" data-testid="bell"><Icon name="bell" :size="18" /><span v-if="hasUnread" class="dot" data-testid="bell-dot" /></router-link>
      <ProfileChip :open="chipOpen" top @toggle="toggleChip" @close="closeMenus" />
    </header>

    <div v-if="!phone" class="rail" data-testid="rail">
      <div class="gmark" title="GRVY Ops">G</div>
      <div class="sp8" />
      <button
        v-for="w in spaces"
        :key="w.id"
        class="ri"
        :class="{ on: w.id === wsId }"
        type="button"
        :aria-label="w.label + ' workspace'"
        :title="w.label"
        :aria-current="w.id === wsId ? 'page' : undefined"
        :data-testid="'rail-' + w.id"
        @click="openWs(w.id)"
      ><Icon :name="w.icon" /></button>
    </div>

    <aside class="sidebar" aria-label="HRM navigation" data-testid="sidebar">
      <div class="sbh">
        <button class="sw" :class="{ open: swOpen }" type="button" aria-haspopup="menu" :aria-expanded="swOpen" data-testid="switcher" @click.stop="toggleSw">
          <span class="logo"><Icon :name="ws.icon" /></span>
          <span class="t"><b>HRM</b><small>{{ ws.label }}</small></span>
          <Icon name="cd" :size="14" />
        </button>
        <div v-if="swOpen" class="pop down" role="menu" data-testid="switcher-menu" @click.stop>
          <button class="mi pin" role="menuitem" type="button" data-testid="back-to-ops-switcher" @click="leave">
            <Icon name="back" /><span class="grow">Back to GRVY Ops<small>Return to the main app</small></span>
          </button>
          <div class="mlab">HRM workspaces</div>
          <button v-for="w in spaces" :key="w.id" class="mi" role="menuitem" type="button" @click="openWs(w.id)">
            <Icon :name="w.icon" /><span class="grow">{{ w.label }}</span><span v-if="w.id === wsId" class="ck"><Icon name="check" /></span>
          </button>
        </div>
      </div>
      <nav class="nav" data-testid="nav">
        <template v-for="g in groups" :key="g.label">
          <div class="glab">{{ g.label }}</div>
          <router-link
            v-for="it in g.items"
            :key="it.id"
            class="nr"
            :class="{ on: it.id === currentId }"
            :to="'/' + it.id"
            :aria-current="it.id === currentId ? 'page' : undefined"
            :data-nav="it.id"
          >
            <Icon :name="it.icon" /><span class="grow">{{ itemLabel(it, role) }}</span>
          </router-link>
        </template>
      </nav>
      <div v-if="!phone" class="sbf"><ProfileChip :open="chipOpen" @toggle="toggleChip" @close="closeMenus" /></div>
    </aside>

    <main class="main">
      <div class="ph">
        <div class="ptitle"><h1 data-testid="page-title">{{ title }}</h1></div>
        <div v-if="!phone" class="pacts">
          <div id="page-actions" class="pacts" />
          <router-link class="ib hbell" to="/notifications" aria-label="Notifications" title="Notifications" data-testid="bell"><Icon name="bell" :size="18" /><span v-if="hasUnread" class="dot" data-testid="bell-dot" /></router-link>
        </div>
      </div>
      <div v-if="session.isQa.value" class="bn blue qa-ro" role="status" data-testid="qa-readonly" style="margin: 0 0 12px"><span>{{ READ_ONLY_TEXT }}</span></div>
      <div class="content" id="content" :class="{ bleed: fullBleed, 'qa-readonly': session.isQa.value }"><router-view /></div>
    </main>
    <div v-if="phone && drawer" class="scrim" @click="drawer = false" />
    <ExitFade />
    <GradeSprite />
    <div v-if="toastText" id="toast" role="status" data-testid="toast">{{ toastText }}</div>
  </div>
</template>

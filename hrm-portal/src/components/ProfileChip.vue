<script setup lang="ts">
import { computed } from 'vue'
import { Avatar } from 'frappe-ui'
import Icon from './Icon.vue'
import GradeBadge from './GradeBadge.vue'
import { useMeStore } from '@/stores/me'
import { useSession } from '@/auth/session'
import { PORTAL_ROLES } from '@/auth/roles'
import { goToMainApp } from '@/auth/leave'
import { useThemeStore } from '@/stores/theme'

const DEV_ROLE_LIST = [...PORTAL_ROLES, 'qa'] as const

const props = defineProps<{ open: boolean; top?: boolean }>()
const emit = defineEmits<{ (e: 'toggle'): void; (e: 'close'): void }>()
const session = useSession()
const theme = useThemeStore()
const me = useMeStore()
const label = computed(() => session.name.value || 'Account')
const sub = computed(() => session.title.value || '')

function back() {
  emit('close')
  goToMainApp()
}
function signOut() {
  emit('close')
  void session.signOut()
}
</script>

<template>
  <div class="chipwrap">
    <button
      class="chip"
      :class="{ open, top }"
      type="button"
      data-testid="chip"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click.stop="emit('toggle')"
    >
      <Avatar :label="label" :size="top ? 'md' : 'lg'" />
      <span class="who">
        <span class="nl"><b>{{ label }}</b><GradeBadge :grade="me.grade" :size="18" focal self /></span>
        <span v-if="!top && sub" class="s1">{{ sub }}</span>
      </span>
      <Icon name="cd" :size="14" />
    </button>
    <div v-if="open" class="pop" :class="top ? 'topr' : 'up'" role="menu" data-testid="chip-menu" @click.stop>
      <div class="mhead">
        <Avatar :label="label" size="xl" />
        <span class="who">
          <span class="nl"><b>{{ label }}</b><GradeBadge :grade="me.grade" :size="20" focal self /></span>
          <small v-if="sub">{{ sub }}</small>
          <small data-testid="role-line">{{ session.role.value }}<template v-if="session.isQa.value"> (QA, read-only)</template></small>
        </span>
      </div>
      <button class="mi pin" role="menuitem" type="button" data-testid="back-to-ops" @click="back">
        <Icon name="back" /><span class="grow">Back to GRVY Ops<small>Return to the main app</small></span>
      </button>
      <router-link class="mi" role="menuitem" to="/my-profile" @click="emit('close')"><Icon name="user" /><span class="grow">My Profile</span></router-link>
      <router-link class="mi" role="menuitem" to="/my-team" @click="emit('close')"><Icon name="users" /><span class="grow">My Team</span></router-link>
      <router-link class="mi" role="menuitem" to="/notifications" @click="emit('close')"><Icon name="bell" /><span class="grow">Notifications</span></router-link>
      <button class="mi" role="menuitem" type="button" data-testid="theme-toggle" @click="theme.toggle()">
        <Icon :name="theme.theme === 'dark' ? 'sun' : 'moon'" /><span class="grow">Toggle theme</span>
        <small>{{ theme.theme === 'dark' ? 'Dark' : 'Light' }}</small>
      </button>
      <template v-if="session.isDev.value">
        <div class="sep" />
        <div class="mlab">Simulate role (localhost only)</div>
        <button
          v-for="r in DEV_ROLE_LIST"
          :key="r"
          class="mi"
          role="menuitem"
          type="button"
          :data-testid="'dev-role-' + r"
          @click="session.setDevRole(r)"
        >
          <span class="grow">{{ r }}</span><span v-if="(r === 'qa' ? session.isQa.value : !session.isQa.value && session.role.value === r)" class="ck"><Icon name="check" /></span>
        </button>
      </template>
      <div class="sep" />
      <button class="mi danger" role="menuitem" type="button" data-testid="sign-out" @click="signOut">
        <Icon name="out" /><span class="grow">Sign out</span>
      </button>
    </div>
  </div>
</template>

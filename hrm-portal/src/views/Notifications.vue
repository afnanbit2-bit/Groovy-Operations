<script setup lang="ts">
// Notifications inbox (mock notifications). Only what is addressed to the signed-in person (the bell's two queries). "Mark read" writes only
// readBy with the person's own name added, like hrmDismissNotif. A notice whose page is built in the portal links there; the others say so.
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import NeedsRules from '@/components/NeedsRules.vue'
import { useNotificationsStore } from '@/stores/notifications'
import { useSession } from '@/auth/session'
import { useToast } from '@/composables'
import { portalRoute, timeAgo } from '@/logic/notifications'
import LoaderLogo from '@/components/LoaderLogo.vue'

const n = useNotificationsStore()
const session = useSession()
const router = useRouter()
const toast = useToast()
onMounted(() => void n.load(true))
const isRead = (readBy: string[] | undefined) => (readBy || []).includes(session.username.value || '')
async function read(id: string | undefined) {
  if (id && !(await n.dismiss(id))) toast('Could not mark it as read. Try again.')
}
</script>

<template>
  <div class="pgw" data-testid="notifications">
    <LoaderLogo v-if="n.status === 'loading' || n.status === 'idle'" label="Loading notifications" />
    <NeedsRules v-else-if="n.status === 'denied'" title="Notifications could not be read" text="The server refused the request. Sign out and in again." />
    <div v-else-if="n.status === 'error'" class="bn red" role="alert"><span>Could not load notifications. Check your connection and try again.</span></div>
    <template v-else>
      <p class="muted" data-testid="unread-count" style="margin: 0 0 8px; font-size: 12.5px">{{ n.unread.length }} unread</p>
      <div class="sb-list">
        <article v-for="x in n.all" :key="x._id" class="sb-req" :data-nid="x._id" :style="isRead(x.readBy) ? 'opacity: 0.75' : ''">
          <div class="hd"><b>{{ x.title }}</b><span v-if="x.actionRequired && !isRead(x.readBy)" class="pill amber">Action needed</span><span v-if="!isRead(x.readBy)" class="pill blue" data-testid="unread">New</span><span class="muted" style="font-size: 12px; margin-left: auto">{{ timeAgo(x.createdAt) }}</span></div>
          <p>{{ x.message }}</p>
          <div class="krow">
            <button v-if="portalRoute(x.actionUrl, session.role.value)" class="btn out sm" type="button" @click="router.push(portalRoute(x.actionUrl, session.role.value)!)">Open</button>
            <span v-else-if="x.actionUrl" class="muted" style="font-size: 12px">Opens in GRVY Ops.</span>
            <button v-if="!isRead(x.readBy) && !session.isQa.value" class="btn out sm" type="button" data-act="read" @click="read(x._id)">Mark read</button>
          </div>
        </article>
        <div v-if="!n.all.length" class="emp"><b>You are all caught up</b><p>New notices addressed to you show here.</p></div>
      </div>
    </template>
  </div>
</template>

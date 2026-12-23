<script setup lang="ts">
// My Team: the org chart, filling the whole area (mock: portal-mock/views-core.js my-team). Built from `reportsTo` only; with no
// hierarchy data the screen says so instead of inventing one.
import { computed, onMounted } from 'vue'
import OrgChart from '@/components/OrgChart.vue'
import { useDirectoryStore } from '@/stores/directory'
import { useMeStore } from '@/stores/me'
import { useSession } from '@/auth/session'
import LoaderLogo from '@/components/LoaderLogo.vue'

const dir = useDirectoryStore()
const me = useMeStore()
const session = useSession()
onMounted(() => {
  void me.load()
  void dir.load()
})
const meIds = computed(() => [session.uid.value || '', me.employee?.name || '', session.username.value || ''])
</script>

<template>
  <div class="fillpage" data-testid="my-team">
    <div v-if="dir.status === 'loading' || dir.status === 'idle'" class="fillmsg"><LoaderLogo label="Loading the team" /></div>
    <div v-else-if="dir.status === 'error'" class="fillmsg" data-testid="team-error">
      <div class="bn red" role="alert"><span>{{ dir.error }}</span></div>
      <button class="btn out" type="button" @click="dir.load(true)">Try again</button>
    </div>
    <div v-else-if="!dir.org.hasHierarchy" class="fillmsg" data-testid="no-hierarchy">
      <div class="kcard" style="max-width: 460px">
        <div class="kcb">
          <div class="emp">
            <span class="ei"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" style="width: 20px; height: 20px"><circle cx="9" cy="8" r="4" /><path d="M1.5 21a7.5 7.5 0 0 1 15 0" /><path d="M16 4.2a4 4 0 0 1 0 7.6M18.5 14.2A7.5 7.5 0 0 1 22.5 21" /></svg></span>
            <b>Hierarchy not set up yet</b>
            <p>Nobody has a reporting line recorded, so there is no org chart to draw. The master hierarchy is built with HR, and it will appear here when it is.</p>
          </div>
        </div>
      </div>
    </div>
    <OrgChart v-else :layout="dir.org" :me-id="meIds" />
  </div>
</template>

<script setup lang="ts">
// Logins: a read-only list of who already has a login and where it came from, so a duplicate is never created. A section of the Policy
// Engine (settings), owners only. Passwords are never shown and nothing here changes anything; resets are done by owners in Security.
// Opens straight to one login from /policy?login=<username>&src=<signup|builtin> (the "View in Logins" link on a sign-up request).
import { onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import Dialog from '@/components/Dialog.vue'
import Icon from '@/components/Icon.vue'
import PAvatar from '@/components/PAvatar.vue'
import { useLoginsStore, type LoginTab } from '@/stores/logins'
import { karachiWhen } from '@/logic/format'
import type { LoginRow } from '@/api/signup'
import LoaderLogo from '@/components/LoaderLogo.vue'

const s = useLoginsStore()
const route = useRoute()
const open = ref<LoginRow | null>(null)
const TABS: Array<[LoginTab, string]> = [['all', 'All'], ['signup', 'Sign-up account'], ['builtin', 'Built-in login'], ['none', 'No login']]
const SRC = { signup: 'Sign-up account', builtin: 'Built-in login' } as const
const nm = (r: LoginRow) => r.name || r.username
const made = (r: LoginRow) => (r.createdAt ? karachiWhen(r.createdAt) : '')
const statusText = (r: LoginRow) => (r.status ? r.status.charAt(0).toUpperCase() + r.status.slice(1) : '')
const joined = (d: string) => (d ? karachiWhen(Date.parse(d + 'T00:00:00Z') - 5 * 3600000) : '')

function deepLink() {
  const u = String(route.query.login || '')
  if (!u || s.status !== 'ready') return
  const hit = s.find(u, String(route.query.src || '')) || s.find(u)
  if (hit) open.value = hit
  document.getElementById('logins')?.scrollIntoView?.({ block: 'start' })
}
onMounted(async () => {
  await s.load()
  deepLink()
  if (route.hash === '#logins') document.getElementById('logins')?.scrollIntoView?.({ block: 'start' })
})
watch(() => [route.query.login, route.query.src], deepLink)
</script>

<template>
  <section class="lg-wrap" data-testid="logins">
    <p class="se-note" style="font-size: 13px; max-width: 70ch; margin: 0">Read only. Shows who already has a login and where it came from, so a duplicate is never created. Passwords are not shown. Owners only.</p>
    <LoaderLogo v-if="s.status === 'idle' || s.status === 'loading'" label="Loading logins" />
    <div v-else-if="s.status === 'off'" class="kcard" data-testid="logins-off"><div class="kcb"><div class="emp"><b>Sign-up backend not deployed</b><p>Logins switch on when the sign-up server functions are deployed.</p></div></div></div>
    <div v-else-if="s.status === 'error'" class="bn red" role="alert" data-testid="logins-error"><span>{{ s.error }}</span></div>
    <template v-else>
      <div class="lg-chips" role="group" aria-label="Filter by source">
        <button v-for="[k, l] in TABS" :key="k" class="chp" :class="{ on: s.tab === k }" type="button" :aria-pressed="s.tab === k" :data-tab="k" @click="s.setTab(k)">{{ l }} <i>{{ s.counts[k] }}</i></button>
      </div>

      <template v-if="s.tab === 'none'">
        <div class="lg-bar">
          <input v-model="s.f.name" class="inp" aria-label="Name" placeholder="Name" />
          <input v-model="s.f.machineId" class="inp" aria-label="Machine ID" placeholder="Machine ID" />
          <span class="sp" /><span class="lg-cnt" data-testid="logins-count">{{ s.filtered ? s.shownNone.length + ' of ' + s.counts.none : s.counts.none }} employees without a login</span>
        </div>
        <div class="tw lg-tw lg-rsp"><table class="kt" style="min-width: 720px" data-testid="nologin-table">
          <thead><tr><th scope="col">Name</th><th scope="col">Machine ID</th><th scope="col">Department</th><th scope="col">Employee</th><th scope="col">Joined</th><th scope="col">Note</th><th scope="col"><span class="lg-sr">Action</span></th></tr></thead>
          <tbody>
            <tr v-for="x in s.shownNone" :key="x.employeeId" class="lg-row" data-testid="nologin-row">
              <td class="lg-nm"><span class="se-who"><PAvatar :name="x.name || '?'" :size="28" /><b>{{ x.name }}</b></span></td>
              <td data-l="Machine ID" class="lg-mono">{{ x.machineId || 'None' }}</td>
              <td data-l="Department">{{ x.department || 'None' }}</td>
              <td data-l="Employee" class="lg-mono">{{ x.employeeId }}</td>
              <td data-l="Joined">{{ joined(x.joinDate) || 'Not recorded' }}</td>
              <td data-l="Note"><span v-if="x.usernamePrefilled" class="pill lg-out" data-testid="prefilled-note">Username pre-filled, not a login</span><span v-else class="muted">None</span></td>
              <td class="lg-act"><RouterLink class="btn out sm" to="/employees">View employee</RouterLink></td>
            </tr>
            <tr v-if="!s.shownNone.length"><td colspan="7" class="lg-empty"><div class="emp"><span class="ei"><Icon name="search" :size="20" /></span><b>{{ s.filtered ? 'No employees match.' : 'Everyone has a login.' }}</b><p>{{ s.filtered ? 'Try a different name or machine ID.' : 'No active employee is without a sign-up account or a built-in login.' }}</p><button v-if="s.filtered" class="btn out sm" type="button" style="margin-top: 8px" @click="s.clear()">Clear filters</button></div></td></tr>
          </tbody>
        </table></div>
        <p class="se-note">These employees have no sign-up account and no built-in login. A sign-up request from any of them will not be flagged.</p>
      </template>

      <template v-else>
        <div class="lg-bar">
          <input v-model="s.f.name" class="inp" aria-label="Name" placeholder="Name" />
          <input v-model="s.f.username" class="inp" aria-label="Username" placeholder="Username" />
          <select v-model="s.f.source" class="inp" aria-label="Source"><option value="">Source</option><option value="signup">Sign-up account</option><option value="builtin">Built-in login</option></select>
          <span class="sp" /><span class="lg-cnt" data-testid="logins-count">{{ s.filtered ? s.shown.length + ' of ' + s.counts[s.tab] : s.shown.length }} logins</span>
        </div>
        <div class="tw lg-tw lg-rsp"><table class="kt" style="min-width: 880px" data-testid="logins-table">
          <thead><tr><th scope="col">Name</th><th scope="col">Username</th><th scope="col">Source</th><th scope="col">Role</th><th scope="col">Department</th><th scope="col">Created</th><th scope="col"><span class="lg-sr">Action</span></th></tr></thead>
          <tbody>
            <tr v-for="r in s.shown" :key="r.source + r.username" class="lg-row" :class="{ 'lg-sel': open && open.username === r.username && open.source === r.source }" data-testid="login-row">
              <td class="lg-nm"><span class="se-who"><PAvatar :name="nm(r)" :size="28" /><b>{{ nm(r) }}</b></span></td>
              <td data-l="Username" class="lg-mono">{{ r.username }}</td>
              <td data-l="Source"><span class="pill" :class="r.source === 'signup' ? 'lg-out' : ''">{{ SRC[r.source] }}</span></td>
              <td data-l="Role"><template v-if="r.role">{{ r.role }}</template><span v-else class="muted">Not recorded</span></td>
              <td data-l="Department"><template v-if="r.department">{{ r.department }}</template><span v-else class="muted">Not linked</span></td>
              <td data-l="Created"><template v-if="made(r)">{{ made(r) }}</template><span v-else class="muted">Built in</span></td>
              <td class="lg-act"><button class="btn out sm" type="button" :aria-label="'View ' + nm(r)" data-testid="login-view" @click="open = r">View</button></td>
            </tr>
            <tr v-if="!s.shown.length"><td colspan="7" class="lg-empty"><div class="emp" data-testid="logins-empty"><span class="ei"><Icon name="search" :size="20" /></span><b>No logins match.</b><p>Try a different name or username, or clear the source filter. If the person is not here, check the No login tab.</p><button class="btn out sm" type="button" style="margin-top: 8px" data-testid="logins-clear" @click="s.clear()">Clear filters</button></div></td></tr>
          </tbody>
        </table></div>
      </template>
    </template>

    <Dialog v-if="open" drawer title="Login detail" @close="open = null">
      <div class="lg-db" data-testid="login-detail">
        <div class="se-who"><PAvatar :name="nm(open)" :size="36" /><b style="font-size: 15px">{{ nm(open) }}</b></div>
        <dl class="lg-dl">
          <dt>Username</dt><dd class="lg-mono" style="font-size: 14px">{{ open.username }}</dd>
          <dt>Linked employee</dt><dd><template v-if="open.employeeId">{{ open.name }} <span class="muted lg-mono">{{ open.employeeId }}</span></template><span v-else class="muted">Not linked to an employee</span></dd>
          <dt>Machine ID</dt><dd class="lg-mono"><template v-if="open.machineId">{{ open.machineId }}</template><span v-else class="muted">None</span></dd>
          <dt>Department</dt><dd><template v-if="open.department">{{ open.department }}</template><span v-else class="muted">None</span></dd>
          <dt>Source</dt><dd><span class="pill" :class="open.source === 'signup' ? 'lg-out' : ''">{{ SRC[open.source] }}</span></dd>
          <dt>Role</dt><dd><template v-if="open.role">{{ open.role }}</template><span v-else class="muted">Not recorded</span></dd>
          <dt>Created</dt><dd><template v-if="made(open)">{{ made(open) }}</template><span v-else class="muted">Built in to the app, no created date</span></dd>
          <dt>Status</dt><dd><span v-if="statusText(open)" class="pill se-dot">{{ statusText(open) }}</span><span v-else class="muted">Not recorded</span></dd>
        </dl>
        <div class="lg-fyi"><Icon name="info" :size="16" /><span>Resets are done by owners in Security. Nothing about the password is shown here.<template v-if="open.source === 'builtin'"> This login comes from the app itself and has no sign-up request.</template></span></div>
        <p class="se-note">Read only. Visible to owners only.</p>
      </div>
    </Dialog>
  </section>
</template>

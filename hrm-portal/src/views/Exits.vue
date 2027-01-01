<script setup lang="ts">
// Exits (Phase 6, behind the Policy switch `exitActive`): cases In progress / Closed / Void, Start an exit, and the Settlement policy (gratuity table, owners only).
// Afnan, Ammar and Mustafa change an exit (the rules say the same). Everything the checks say comes from the main app's own builders (logic/exits.ts, parity-tested).
// The settlement is prepared, approved and printed in the Settlement panel (components/ExitSettlement.vue); an older one approved in GRVY Ops is shown as one line, and Close needs it. Writes run only with VITE_EXITS_WRITE.
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import ExitSettlement from '@/components/ExitSettlement.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import PAvatar from '@/components/PAvatar.vue'
import { useExitsStore, type ExitRow } from '@/stores/exits'
import { useDefsStore } from '@/stores/policy'
import { useToast } from '@/composables'
import { fmtDate } from '@/logic/format'
import { pkr } from '@/logic/payslip'
import { useSession } from '@/auth/session'
import { whyOff } from '@/data/offReasons'

const session = useSession()
import * as X from '@/logic/exits'
import LoaderLogo from '@/components/LoaderLogo.vue'
import LeaverRoles from '@/components/LeaverRoles.vue'
import { useKitPart } from '@/lib/kit'

const xs = useExitsStore()
const ps = useDefsStore()
const toast = useToast()
const tab = ref<'open' | 'closed' | 'void' | 'start' | 'policy' | 'roles'>('open')
const leaverOn = useKitPart('Roles:leaver', xs.canManage) // off: no tab, and closing an exit asks nothing more
const dlg = ref<'' | 'start' | 'edit' | 'move' | 'tick' | 'close'>('')
const target = ref('')
const toStatus = ref('')
const tickKey = ref('')
const tickDone = ref(true)
const text = ref('')
const err = ref('')
const form = ref({ employeeId: '', type: 'resignation', noticeGivenDate: '', lastWorkingDay: '', reason: '', noticeNote: '' })
const rolesNote = ref('') // what became of the person's roles after a close
const grat = ref('')
const gratWhy = ref('')
onMounted(async () => {
  await Promise.all([xs.load(), ps.load()])
  grat.value = X.hexitGratuityText(ps.gratuityRows)
})

const cur = computed(() => xs.rows.find((r) => r._id === target.value) || null)
const shown = computed(() => (tab.value === 'closed' ? xs.groups.closed : tab.value === 'void' ? xs.groups.void : xs.groups.open))
const dt = (d?: string) => (d ? fmtDate(d) : '-')
const PILL: Record<string, string> = { draft: 'gray', notice: 'amber', clearance: 'blue', settled: 'green', closed: 'gray', void: 'red' }
const next = (r: ExitRow) => ((X.HEXIT_NEXT as Record<string, string[]>)[r.status] || [])
const doneCount = (r: ExitRow) => (r.checklist || []).filter((c) => c.done).length
/** the new panel: while in clearance, and for any saved settlement in the new shape (legacy approved ones keep the one-line view) */
const showPanel = (r: ExitRow) => r.status === 'clearance' || typeof (r.settlement?.figures as any)?.pendingSalary === 'number'
const settle = (r: ExitRow) => r.settlement?.state || 'not prepared'
const typeOpts = X.HEXIT_TYPES.map((t: string) => [t, X.hexitTypeLabel(t)] as const)

function show(d: typeof dlg.value, id = '') {
  target.value = id
  text.value = ''
  err.value = ''
  tickKey.value = ''
  const r = xs.rows.find((x) => x._id === id)
  if (d === 'start') form.value = { employeeId: xs.startable[0]?._id || '', type: 'resignation', noticeGivenDate: xs.today, lastWorkingDay: '', reason: '', noticeNote: '' }
  if (d === 'edit' && r) form.value = { employeeId: r.employeeId, type: r.type, noticeGivenDate: r.noticeGivenDate, lastWorkingDay: r.lastWorkingDay, reason: r.reason, noticeNote: r.noticeNote || '' }
  dlg.value = d
}
async function run(p: Promise<{ ok: boolean; message: string; roles?: Promise<string | null> }>) {
  const r = await p
  if (r.ok) {
    toast(r.message)
    dlg.value = ''
    if (tab.value === 'start') tab.value = 'open'
    void r.roles?.then((t) => {
      if (!t) return
      rolesNote.value = t
      toast(t)
    })
  } else err.value = r.message
}
const startGo = () => run(xs.start(form.value.employeeId, { type: form.value.type, noticeGivenDate: form.value.noticeGivenDate, lastWorkingDay: form.value.lastWorkingDay, reason: form.value.reason, noticeNote: form.value.noticeNote }))
const editGo = () => run(xs.edit(target.value, { type: form.value.type, noticeGivenDate: form.value.noticeGivenDate, lastWorkingDay: form.value.lastWorkingDay, reason: form.value.reason, noticeNote: form.value.noticeNote }, cur.value?.rev))
function ask(r: ExitRow, to: string) {
  toStatus.value = to
  show('move', r._id)
}
function askTick(r: ExitRow, key: string, done: boolean) {
  tickKey.value = key
  tickDone.value = done
  target.value = r._id
  text.value = ''
  err.value = ''
  dlg.value = 'tick'
}
async function saveGrat() {
  const r = await ps.saveGratuity(grat.value, gratWhy.value)
  if (r.ok) {
    toast(r.message)
    gratWhy.value = ''
  } else toast(r.message)
}
</script>

<template>
  <div v-if="!xs.canManage" class="pgw" data-testid="exits-denied"><NeedsRules title="Afnan, Ammar and Mustafa only." text="Exits are handled by Afnan, Ammar and Mustafa. Ask one of them if you need something here." /></div>
  <div v-else class="pgw" data-testid="exits">
    <PageActions><button v-if="xs.status === 'ready' && xs.pol.active && !session.isQa.value" class="btn pri" type="button" data-testid="start-exit" :title="whyOff({ off: !xs.writeOn })" @click="show('start')">Start an exit</button></PageActions>
    <LoaderLogo v-if="xs.status === 'idle' || xs.status === 'loading'" label="Loading exits" />
    <NeedsRules v-else-if="xs.status === 'denied'" title="This login cannot read exits" text="The rules let Afnan, Ammar and Mustafa read exits. Nothing was loaded." />
    <div v-else-if="xs.status === 'error'" class="bn red" role="alert"><span>Could not load the exits. Check your connection and try again.</span></div>
    <template v-else>
      <div v-if="!xs.pol.active" class="bn amber" role="status" data-testid="exit-off"><span>Employee exit is switched off. No exit can be started or changed. An owner turns it on in Policy Engine (Employee Exit Active). Cases already saved are shown below.</span></div>
      <div v-if="xs.pol.invalid.length" class="bn red" role="alert"><span>These exit policy values are not usable and are treated as not set: {{ xs.pol.invalid.join(', ') }}.</span></div>
      <div class="tabs" role="tablist">
        <button v-for="t in ([['open', 'In progress', xs.groups.open.length], ['closed', 'Closed', xs.groups.closed.length], ['void', 'Void', xs.groups.void.length], ['start', 'Start an exit', -1], ['policy', 'Settlement policy', -1], ['roles', 'Roles and login', -1]] as const).filter((x) => (x[0] !== 'start' || !session.isQa.value) && (x[0] !== 'roles' || leaverOn))" :key="t[0]" class="tab" :class="{ on: tab === t[0] }" role="tab" type="button" :data-tab="t[0]" :aria-selected="tab === t[0]" @click="tab = t[0]">{{ t[1] }}<span v-if="t[2] >= 0" class="tc">{{ t[2] }}</span></button>
      </div>

      <div v-if="rolesNote" class="bn blue" role="status" data-testid="roles-note"><span>{{ rolesNote }}</span><button v-if="leaverOn && tab !== 'roles'" class="btn out sm" type="button" @click="tab = 'roles'">Open the login task</button></div>
      <template v-if="tab === 'open' || tab === 'closed' || tab === 'void'">
        <div class="sc-list" data-testid="exit-list">
          <article v-for="r in shown" :key="r._id" class="sc-ac" :data-exit="r._id">
            <div class="h"><PAvatar :name="r.employeeName || '?'" :size="28" /><b>{{ r.employeeName }}</b><span class="pill gray">{{ X.hexitTypeLabel(r.type) }}</span><span class="sp" /><span class="pill" :class="PILL[r.status] || 'gray'">{{ X.hexitStatusLabel(r.status) }}</span></div>
            <div class="sc-g2">
              <span><small>Notice given</small>{{ dt(r.noticeGivenDate) }}</span>
              <span><small>Last working day</small>{{ dt(r.lastWorkingDay) }}</span>
              <span><small>Checklist</small>{{ doneCount(r) }} of {{ (r.checklist || []).length }} cleared</span>
              <span><small>Settlement</small>{{ settle(r) }}</span>
            </div>
            <p style="margin: 0">{{ r.reason }}</p>
            <p v-if="r.noticeNote" class="muted" style="margin: 0; font-size: 12.5px">Notice note: {{ r.noticeNote }}</p>
            <p v-if="r.voidReason" class="muted" style="margin: 0; font-size: 12.5px">Void: {{ r.voidReason }}</p>
            <ExitSettlement v-if="showPanel(r)" :row="r" />
            <div v-else-if="r.settlement?.state === 'approved' && r.settlement.figures" class="sc-panel" data-testid="settlement">
              <div class="r"><span>Settlement (approved in GRVY Ops)</span><span>{{ pkr(Number((r.settlement.figures as any).net ?? (r.settlement.figures as any).netPayable ?? 0)) }}</span></div>
            </div>
            <div v-if="r.status === 'notice' || r.status === 'clearance'" data-testid="checklist">
              <div v-for="c in r.checklist" :key="c.key" class="rc-ck" :class="{ done: c.done }" :data-item="c.key">
                <label class="chk"><input type="checkbox" :checked="c.done" :disabled="xs.busy || !xs.pol.active" :title="whyOff({ off: !xs.writeOn })" :aria-label="c.label" @change="askTick(r, c.key, ($event.target as HTMLInputElement).checked)" /> {{ c.label }}</label>
                <span class="own">{{ c.done ? 'Cleared by ' + c.byName : 'Open' }}</span>
              </div>
            </div>
            <div class="f">
              <button v-if="r.status === 'draft' || r.status === 'notice'" class="btn out sm" type="button" data-act="edit" :title="whyOff({ off: !xs.writeOn })" @click="show('edit', r._id)">Edit details</button>
              <template v-for="s in next(r)" :key="s">
                <button v-if="s === 'closed'" class="btn pri sm" type="button" data-act="close" :disabled="xs.busy" :title="whyOff({ off: !xs.writeOn })" @click="show('close', r._id)">Close exit</button>
                <button v-else class="btn sm" :class="s === 'void' ? 'out' : 'pri'" :style="s === 'void' ? 'color: var(--r-fg)' : ''" type="button" :data-act="'to-' + s" :disabled="xs.busy" :title="whyOff({ off: !xs.writeOn })" @click="ask(r, s)">{{ s === 'void' ? 'Void' : s === 'draft' ? 'Reopen as draft' : 'Move to ' + X.hexitStatusLabel(s) }}</button>
              </template>
            </div>
          </article>
          <section v-if="!shown.length" class="kcard"><div class="kcb"><div class="emp"><b>No exits here</b><p>Nothing in this tab.</p></div></div></section>
        </div>
      </template>

      <section v-else-if="tab === 'start'" class="kcard" data-testid="start-tab">
        <div class="kch"><b>Start an exit</b></div>
        <div class="kcb">
          <p class="muted" style="margin: 0 0 8px; font-size: 13px">Records a resignation, termination or end of contract as a draft. {{ xs.startable.length }} people can have an exit started.</p>
          <button class="btn pri" type="button" :disabled="!xs.pol.active || !xs.startable.length || session.isQa.value" @click="show('start')">Start an exit</button>
        </div>
      </section>

      <LeaverRoles v-else-if="tab === 'roles'" :key="rolesNote" :rows="xs.rows" @close-exit="show('close', $event)" />

      <section v-else class="kcard" data-testid="policy-tab">
        <div class="kch"><b>Settlement policy</b></div>
        <div class="kcb">
          <div class="rc-kv"><span>Employee Exit Active</span><b>{{ xs.pol.active ? 'On' : 'Off' }}</b></div>
          <div class="rc-kv"><span>Notice days on exit</span><b>{{ xs.pol.noticeDays || 'Not set' }}</b></div>
          <p class="muted" style="font-size: 12.5px">The first two are policy cards on the Policy Engine screen. The gratuity table is below. No figure is built in: with an empty table no gratuity is paid.</p>
          <div v-if="ps.gratuityBad" class="bn red" role="alert"><span>The saved gratuity table has a bad row, so none of it is used.</span></div>
          <div class="kform" style="grid-template-columns: 1fr">
            <div class="kf"><label for="gr-t">Gratuity table (one row per line: years of service, days of pay per year)</label><textarea id="gr-t" v-model="grat" class="inp ta" rows="4" :disabled="!ps.isOwner" data-testid="gratuity" placeholder="5,15" /></div>
            <div v-if="ps.isOwner" class="kf"><label for="gr-w">Reason for the change*</label><input id="gr-w" v-model="gratWhy" class="inp" maxlength="300" data-testid="gratuity-why" /></div>
          </div>
          <p v-if="!ps.isOwner" class="muted" style="font-size: 12.5px">Only an owner changes the table.</p>
          <button v-else class="btn pri" type="button" data-testid="gratuity-save" :disabled="ps.busy" :title="whyOff({ off: !ps.writeOn })" @click="saveGrat">Save gratuity table</button>
        </div>
      </section>
    </template>

    <Dialog v-if="dlg === 'start' || dlg === 'edit'" :title="dlg === 'start' ? 'Start an exit' : 'Edit exit details'" @close="dlg = ''">
      <div class="kform" data-testid="exit-form">
        <div v-if="dlg === 'start'" class="kf"><label for="ex-emp">Person*</label><select id="ex-emp" v-model="form.employeeId" class="inp"><option v-for="e in xs.startable" :key="e._id" :value="e._id">{{ e.name }}</option></select></div>
        <div class="kf"><label for="ex-type">Type*</label><select id="ex-type" v-model="form.type" class="inp"><option v-for="t in typeOpts" :key="t[0]" :value="t[0]">{{ t[1] }}</option></select></div>
        <div class="kf"><label for="ex-n">Notice given*</label><input id="ex-n" v-model="form.noticeGivenDate" class="inp" type="date" /></div>
        <div class="kf"><label for="ex-l">Last working day*</label><input id="ex-l" v-model="form.lastWorkingDay" class="inp" type="date" /></div>
        <div class="kf rc-full"><label for="ex-r">Reason*</label><textarea id="ex-r" v-model="form.reason" class="inp ta" rows="2" maxlength="300" /></div>
        <div class="kf rc-full"><label for="ex-nn">Notice note (needed when the notice is shorter than {{ xs.pol.noticeDays || 'the policy' }} days)</label><input id="ex-nn" v-model="form.noticeNote" class="inp" maxlength="300" /></div>
      </div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="dlg = ''">Cancel</button><button class="btn pri" type="button" data-testid="exit-go" :disabled="xs.busy" :title="whyOff({ off: !xs.writeOn })" @click="dlg === 'start' ? startGo() : editGo()">{{ dlg === 'start' ? 'Save as draft' : 'Save details' }}</button></template>
    </Dialog>
    <Dialog v-if="dlg === 'move' || dlg === 'close' || dlg === 'tick'" :title="dlg === 'close' ? 'Close exit' : dlg === 'tick' ? (tickDone ? 'Clear this item' : 'Un-tick this item') : toStatus === 'void' ? 'Void exit' : 'Move exit'" @close="dlg = ''">
      <p class="muted" style="margin: 0 0 8px; font-size: 13px">{{ cur?.employeeName }}<template v-if="dlg === 'move'">: to {{ X.hexitStatusLabel(toStatus) }}.</template><template v-if="dlg === 'close'">. The person becomes inactive. The record is kept.</template></p>
      <div class="kform" style="grid-template-columns: 1fr"><div class="kf"><label for="ex-note">Note{{ toStatus === 'void' && dlg === 'move' ? '*' : '' }}</label><textarea id="ex-note" v-model="text" class="inp ta" rows="2" maxlength="300" data-testid="exit-note" /></div></div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="dlg = ''">Cancel</button><button class="btn pri" type="button" data-testid="note-go" :disabled="xs.busy" :title="whyOff({ off: !xs.writeOn })" @click="run(dlg === 'close' ? xs.close(target, text, cur?.rev) : dlg === 'tick' ? xs.tick(target, tickKey, tickDone, text, cur?.rev) : xs.move(target, toStatus, text, cur?.rev))">Confirm</button></template>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
// Piece Rates (Phase 6): the rate card. Rates are whole paisa per piece or per dozen, from a day, for one article or all articles. A change is a NEW rate with a later day; an old rate
// is never edited, only voided (with a reason). Owners and Mustafa read it; only owners add or void. Writes run only with VITE_POLICY_WRITE=live. No pay is calculated here (Phase 7).
import { onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import { usePieceRatesStore } from '@/stores/pieceRates'
import { useToast } from '@/composables'
import { fmtDate } from '@/logic/format'
import { ppieceRatePaisaText } from '@/logic/pieceRates'

const rs = usePieceRatesStore()
const toast = useToast()
const dlg = ref<'' | 'add' | 'void'>('')
const target = ref('')
const why = ref('')
const err = ref('')
const f = ref({ articleCode: '', unit: 'piece', rate: '', effectiveFrom: '', note: '' })
onMounted(() => void rs.load())

const STATE: Record<string, [string, string]> = { inforce: ['In force', 'green'], scheduled: ['Scheduled', 'blue'], earlier: ['Earlier', 'gray'], void: ['Void', 'red'] }
function show(d: typeof dlg.value, id = '') {
  target.value = id
  why.value = ''
  err.value = ''
  if (d === 'add') f.value = { articleCode: '', unit: 'piece', rate: '', effectiveFrom: rs.today, note: '' }
  dlg.value = d
}
async function go() {
  const r = dlg.value === 'add' ? await rs.add(f.value) : await rs.voidRate(target.value, why.value)
  if (r.ok) {
    toast(r.message)
    dlg.value = ''
  } else err.value = r.message
}
</script>

<template>
  <div v-if="!rs.canView" class="pgw" data-testid="rates-denied"><NeedsRules title="Owners and Mustafa only." text="The piece rate card is for owners and Mustafa. Ask one of them if you need something here." /></div>
  <div v-else class="pgw" data-testid="piece-rates">
    <PageActions><button v-if="rs.status === 'ready' && rs.isOwner" class="btn pri" type="button" data-testid="add-rate" @click="show('add')">Add rate</button></PageActions>
    <div v-if="rs.status === 'idle' || rs.status === 'loading'" class="muted">Loading the rate card.</div>
    <NeedsRules v-else-if="rs.status === 'denied'" title="This login cannot read piece rates" text="The rules let owners and Mustafa read the rate card. Nothing was loaded." />
    <div v-else-if="rs.status === 'error'" class="bn red" role="alert"><span>Could not load the rate card. Check your connection and try again.</span></div>
    <template v-else>
      <div v-if="!rs.isOwner" class="bn blue" role="status"><span>You can read the rate card. Only an owner adds or voids a rate.</span></div>
      <div v-else-if="!rs.writeOn" class="bn blue" role="status" data-testid="write-off"><span>Adding and voiding from here is switched off until the switch is turned on (VITE_POLICY_WRITE). You can read everything. Use GRVY Ops, Policy Engine, for now.</span></div>
      <section v-for="g in rs.view.groups" :key="g.articleCode" class="kcard" :data-article="g.articleCode || 'all'">
        <div class="kch"><b>{{ g.label }}</b><span class="pill gray">{{ g.items.length }} rate{{ g.items.length === 1 ? '' : 's' }}</span></div>
        <div class="kcb"><div class="tw"><table class="kt" style="min-width: 520px"><thead><tr><th scope="col">Rate</th><th scope="col">From</th><th scope="col">State</th><th scope="col">Note</th><th scope="col" /></tr></thead><tbody>
          <tr v-for="it in g.items" :key="it.id" :data-rate="it.id">
            <td>{{ ppieceRatePaisaText(it.ratePaisa, it.unit) }}</td><td>{{ fmtDate(it.effectiveFrom) }}</td>
            <td><span class="pill" :class="(STATE[it.state] || ['', 'gray'])[1]">{{ (STATE[it.state] || [it.state])[0] }}</span><span v-if="it.tie" class="muted"> same day as another</span></td>
            <td>{{ it.voidReason ? 'Void: ' + it.voidReason : it.note }}</td>
            <td style="text-align: right"><button v-if="rs.isOwner && it.status === 'active'" class="btn out sm" type="button" data-act="void" style="color: var(--r-fg)" @click="show('void', it.id)">Void</button></td>
          </tr>
        </tbody></table></div></div>
      </section>
      <section v-if="!rs.view.groups.length" class="kcard"><div class="kcb"><div class="emp"><b>No rates yet</b><p>{{ rs.isOwner ? 'Press Add rate to set the first one.' : 'An owner adds the first rate.' }}</p></div></div></section>
    </template>

    <Dialog v-if="dlg === 'add'" title="Add rate" @close="dlg = ''">
      <div class="kform" data-testid="rate-form">
        <div class="kf"><label for="pr-a">Article code (blank = all articles)</label><input id="pr-a" v-model="f.articleCode" class="inp" maxlength="20" /></div>
        <div class="kf"><label for="pr-u">Per*</label><select id="pr-u" v-model="f.unit" class="inp"><option value="piece">Piece</option><option value="dozen">Dozen</option></select></div>
        <div class="kf"><label for="pr-r">Rate in rupees*</label><input id="pr-r" v-model="f.rate" class="inp" inputmode="decimal" /></div>
        <div class="kf"><label for="pr-d">Effective from*</label><input id="pr-d" v-model="f.effectiveFrom" class="inp" type="date" /></div>
        <div class="kf rc-full"><label for="pr-n">Note</label><input id="pr-n" v-model="f.note" class="inp" maxlength="200" /></div>
      </div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="dlg = ''">Cancel</button><button class="btn pri" type="button" data-testid="rate-go" :disabled="rs.busy" @click="go">Add rate</button></template>
    </Dialog>
    <Dialog v-if="dlg === 'void'" title="Void rate" @close="dlg = ''">
      <div class="kform" style="grid-template-columns: 1fr"><div class="kf"><label for="pr-w">Reason*</label><input id="pr-w" v-model="why" class="inp" maxlength="200" data-testid="void-reason" /></div></div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="dlg = ''">Cancel</button><button class="btn pri" type="button" data-testid="rate-go" :disabled="rs.busy" style="background: var(--r-fg)" @click="go">Void rate</button></template>
    </Dialog>
  </div>
</template>

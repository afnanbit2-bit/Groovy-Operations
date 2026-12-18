<script setup lang="ts">
// Grade bands editor (payroll extras, screen 4). P1 to P5 from basic salary: "up to" for P1 to P4 (each next "from" is that plus 1), annual increment percent and Active.
// Preview first (who would change grade), then Apply with a reason. A preview that no longer matches the bands is refused. Owner only, and only with the switches on.
import { computed, ref, watch } from 'vue'
import { useDefsStore } from '@/stores/policy'
import { useEmployeesStore } from '@/stores/employees'
import { useToast } from '@/composables'
import { PPE_GRADES, ppeBandExtras, ppeBandsFromInputs, ppeEffPaygrades, type PpePreview } from '@/logic/ppolEdit'
import { BAND_KEYS, histWhen, histWhat, draftNum } from '@/logic/policyEditView'
import { fmtTime12 } from '@/logic/format'

const ps = useDefsStore()
const emps = useEmployeesStore()
const toast = useToast()
const pk = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-US')
const num = (n: number) => Math.round(n).toLocaleString('en-US')

const saved = computed(() => ps.norm.bands as Array<{ grade: string; min: number; max: number }>)
const savedPg = computed(() => ppeEffPaygrades(ps.doc))
const editable = computed(() => ps.isOwner && ps.writeOn)

interface Draft { max: Record<string, string>; inc: Record<string, string>; on: Record<string, boolean> }
function fresh(): Draft {
  const pg = savedPg.value
  const d: Draft = { max: {}, inc: {}, on: {} }
  for (const g of PPE_GRADES) {
    d.max[g] = String(pg[g].salaryMax)
    d.inc[g] = String(pg[g].incrementPercent)
    d.on[g] = pg[g].active === true
  }
  return d
}
const draft = ref<Draft>(fresh())
watch(() => ps.doc, () => { draft.value = fresh() })

const preview = ref<PpePreview | null>(null)
const madeAt = ref('')
const stale = ref(false)
const reason = ref('')
const msg = ref('')
const msgKind = ref<'' | 'err' | 'ok'>('')
const busy = ref(false)

/** The draft read by the logic: the same checks the preview makes, shown inline before any button is pressed. */
const check = computed(() => {
  const raw: Record<string, { incrementPercent: unknown; active: unknown }> = {}
  const maxes: Record<string, unknown> = {}
  for (const g of PPE_GRADES) {
    raw[g] = { incrementPercent: draft.value.inc[g], active: draft.value.on[g] }
    if (g !== 'P5') maxes[g] = draftNum(draft.value.max[g])
  }
  const ex = ppeBandExtras(raw)
  if (!ex.ok) return { error: ex.error, changed: false }
  const b = ppeBandsFromInputs(ps.doc, { maxes, extra: ex.extra })
  if (!b.ok) return b.code === 'nochange' ? { error: '', changed: false } : { error: b.error, changed: false }
  return { error: '', changed: true }
})
const froms = computed(() => {
  const out: Record<string, string> = { P1: '0' }
  let prev = 0
  for (const g of PPE_GRADES.slice(0, 4)) {
    const n = draftNum(draft.value.max[g])
    prev = Number.isFinite(n) && n >= 1 ? n : NaN
    const next = PPE_GRADES[PPE_GRADES.indexOf(g) + 1]
    out[next] = Number.isFinite(prev) ? num(prev + 1) : '-'
  }
  out.P1 = '0'
  return out
})
const changedGrade = (g: string) => {
  const pg = savedPg.value[g]
  return String(pg.salaryMax) !== draft.value.max[g].trim() && g !== 'P5' || String(pg.incrementPercent) !== draft.value.inc[g].trim() || (pg.active === true) !== draft.value.on[g]
}
function touch() {
  msg.value = ''
  msgKind.value = ''
  if (preview.value) stale.value = true
}
const setMax = (g: string, v: string) => { draft.value = { ...draft.value, max: { ...draft.value.max, [g]: v } }; touch() }
const setInc = (g: string, v: string) => { draft.value = { ...draft.value, inc: { ...draft.value.inc, [g]: v } }; touch() }
const setOn = (g: string, v: boolean) => { draft.value = { ...draft.value, on: { ...draft.value.on, [g]: v } }; touch() }

async function doPreview() {
  msg.value = ''
  msgKind.value = ''
  if (check.value.error) return void ((msg.value = check.value.error), (msgKind.value = 'err'))
  busy.value = true
  const maxes: Record<string, unknown> = {}
  const extras: Record<string, { incrementPercent: unknown; active: unknown }> = {}
  for (const g of PPE_GRADES) {
    if (g !== 'P5') maxes[g] = draftNum(draft.value.max[g])
    extras[g] = { incrementPercent: draft.value.inc[g], active: draft.value.on[g] }
  }
  const r = (await ps.bandsPreview(maxes, extras)) as { ok: boolean; message: string; code?: string; preview?: PpePreview }
  busy.value = false
  if (!r.ok || !r.preview) {
    preview.value = null
    msg.value = r.code === 'nochange' ? 'No change. The bands are the same as the saved ones.' : r.message
    msgKind.value = 'err'
    return
  }
  const d = new Date()
  madeAt.value = fmtTime12(String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'))
  preview.value = r.preview
  stale.value = false
}
async function apply() {
  msg.value = ''
  msgKind.value = ''
  const bad = (t: string) => void ((msg.value = t), (msgKind.value = 'err'))
  if (!preview.value) return bad('Preview first. Apply needs a preview.')
  if (stale.value) return bad('Refused: the preview is out of date. Preview again.')
  if (!reason.value.trim()) return bad('Add a reason first.')
  busy.value = true
  const pv = preview.value
  const r = await ps.regradeApply({ plan: pv.plan, polNew: pv.polNew, reason: reason.value, trigger: pv.trigger })
  busy.value = false
  if (!r.ok) {
    if (r.code === 'stale') stale.value = true
    return bad(r.code === 'stale' ? 'Refused: the preview is out of date. Preview again.' : r.message)
  }
  toast(r.message)
  msg.value = r.message
  msgKind.value = 'ok'
  preview.value = null
  stale.value = false
  reason.value = ''
}

const rows = computed(() => preview.value?.plan.rows ?? [])
const total = computed(() => rows.value.length + (preview.value?.plan.unchanged ?? 0))
const deptOf = (id: string) => String(emps.rows.find((e) => e && e._id === id)?.department ?? '')
const hist = computed(() => ps.log.filter((l) => (BAND_KEYS as readonly string[]).includes(l.policyKey)).slice(0, 8))
const needsEmp = computed(() => ps.isOwner && ps.writeOn && !ps.regradeOn)
</script>

<template>
  <section class="kcard" data-testid="bands">
    <div class="kch"><b>Grade bands</b></div>
    <div class="kcb">
      <p class="muted" style="margin: 0 0 8px; font-size: 12.5px">Grade P1 to P5 comes from basic salary. Preview first, then apply.</p>
      <div v-if="!ps.isOwner" class="bn blue" role="status" data-testid="bands-ro"><span>Read only. Only an owner can change grade bands.</span></div>
      <div v-else-if="!ps.writeOn" class="bn blue" role="status" data-testid="bands-off"><span>Changing grade bands is switched off until the switch is turned on (VITE_POLICY_WRITE). You can read everything. Use GRVY Ops, Policy Engine, for now.</span></div>
      <div v-else-if="needsEmp" class="bn blue" role="status" data-testid="bands-emp-off"><span>You can preview. Applying moves people, so it also needs the employees switch turned on (VITE_EMPLOYEES_WRITE).</span></div>
      <div class="tw"><table class="kt" style="min-width: 520px">
        <thead><tr><th scope="col">Grade</th><th scope="col" style="text-align: right">Salary min</th><th scope="col" style="text-align: right">Salary max</th><th scope="col" style="text-align: right">Increment %</th><th scope="col">Active</th></tr></thead>
        <tbody>
          <tr v-for="b in saved" :key="b.grade" :data-grade="b.grade">
            <td><b>{{ b.grade }}</b> <span v-if="editable && changedGrade(b.grade)" class="pill amber">changed</span></td>
            <template v-if="editable">
              <td style="text-align: right" :data-from="b.grade">{{ froms[b.grade] }}</td>
              <td style="text-align: right"><input v-if="b.grade !== 'P5'" class="inp" style="width: 110px; text-align: right" inputmode="numeric" :aria-label="b.grade + ' salary max'" :data-max="b.grade" :value="draft.max[b.grade]" @input="setMax(b.grade, ($event.target as HTMLInputElement).value)" /><span v-else class="muted">No limit</span></td>
              <td style="text-align: right"><input class="inp" style="width: 80px; text-align: right" inputmode="decimal" :aria-label="b.grade + ' increment percent'" :data-inc="b.grade" :value="draft.inc[b.grade]" @input="setInc(b.grade, ($event.target as HTMLInputElement).value)" /></td>
              <td><input type="checkbox" :aria-label="b.grade + ' active'" :data-on="b.grade" :checked="draft.on[b.grade]" @change="setOn(b.grade, ($event.target as HTMLInputElement).checked)" /></td>
            </template>
            <template v-else>
              <td style="text-align: right">{{ num(b.min) }}</td>
              <td style="text-align: right">{{ Number.isFinite(b.max) ? num(b.max) : 'No limit' }}</td>
              <td style="text-align: right">{{ savedPg[b.grade].incrementPercent }}%</td>
              <td>{{ savedPg[b.grade].active ? 'Yes' : 'No' }}</td>
            </template>
          </tr>
        </tbody>
      </table></div>
      <template v-if="editable">
        <p class="muted" style="margin: 8px 0 0; font-size: 12.5px">Changing a max moves the next grade's min to max plus 1.</p>
        <div v-if="check.error" class="se-err" role="alert" data-testid="bands-invalid">{{ check.error }}</div>
        <div class="sc-save on" style="margin-top: 8px"><button class="btn out" type="button" data-testid="bands-preview" :disabled="busy || !!check.error" @click="doPreview">Preview changes</button></div>

        <div v-if="preview" class="kcard" style="margin-top: 12px" data-testid="bands-preview-card">
          <div class="kch"><b>Preview</b><span class="muted" style="font-size: 12px">made {{ madeAt }}</span></div>
          <div class="kcb">
            <div v-if="stale" class="bn amber" role="alert" data-testid="bands-stale"><span><b>This preview is out of date.</b> The bands or an employee's pay changed after it was made. Apply is refused until you preview again.</span></div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 8px"><span class="pill blue" data-testid="bands-count">{{ rows.length }} of {{ total }} employees would change grade</span><span class="pill gray">{{ preview.plan.unchanged }} stay the same</span></div>
            <div v-if="rows.length" class="tw"><table class="kt" style="min-width: 460px" data-testid="bands-movers"><thead><tr><th scope="col">Employee</th><th scope="col">Department</th><th scope="col" style="text-align: right">Basic</th><th scope="col">Grade</th></tr></thead><tbody>
              <tr v-for="r in rows.slice(0, 6)" :key="r.employeeId"><td>{{ r.name }} <span class="muted" style="font-size: 12px">{{ r.employeeId }}</span></td><td>{{ deptOf(r.employeeId) }}</td><td style="text-align: right">{{ pk(r.amount) }}</td><td>{{ r.from || 'none' }} to <b>{{ r.to }}</b></td></tr>
            </tbody></table></div>
            <p v-if="rows.length > 6" class="muted" style="margin: 6px 0 0; font-size: 12.5px">and {{ rows.length - 6 }} more</p>
            <p v-if="!rows.length" class="muted" style="margin: 0; font-size: 12.5px">Nobody changes grade with these bands.</p>
          </div>
        </div>

        <div class="kform" style="grid-template-columns: 1fr; margin-top: 12px"><div class="kf"><label for="gb-reason">Reason (required, saved in the change history)*</label><textarea id="gb-reason" v-model="reason" class="inp" rows="2" maxlength="300" placeholder="Why are the bands changing?" data-testid="bands-reason" /></div></div>
        <div style="display: flex; gap: 10px; align-items: center; margin-top: 8px"><button class="btn pri" type="button" data-testid="bands-apply" :disabled="busy || !ps.regradeOn" @click="apply">Apply</button><span v-if="msg" :class="msgKind === 'err' ? 'se-err' : 'muted'" :role="msgKind === 'err' ? 'alert' : 'status'" data-testid="bands-msg">{{ msg }}</span></div>
      </template>

      <h4 style="margin: 16px 0 6px">Change history</h4>
      <ul v-if="hist.length" style="margin: 0; padding-left: 18px" data-testid="bands-history"><li v-for="h in hist" :key="h._id"><b>{{ histWhat(h) }}</b><br /><small class="muted">{{ h.changedBy }}, {{ histWhen(h.changedAt) }}. Reason: {{ h.reason }}</small></li></ul>
      <p v-else class="muted" style="margin: 0; font-size: 12.5px" data-testid="bands-history-empty">No changes yet.</p>
    </div>
  </section>
</template>

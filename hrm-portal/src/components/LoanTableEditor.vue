<script setup lang="ts">
// Loan table and rules editor (payroll extras, screen 5): per grade limits, the loan rules and the deduction order. One reason covers the save; only what changed is written
// (a loan table, loan rules and deduction order each get their own change log row). Owner only, and only with the policy switch on.
import { computed, ref, watch } from 'vue'
import { useDefsStore } from '@/stores/policy'
import { useToast } from '@/composables'
import { ppolValidate } from '@/logic/ppol'
import { PPE_GRADES } from '@/logic/ppolEdit'
import { LOAN_KEYS, ORDER_LABEL, histWhen, histWhat, draftNum } from '@/logic/policyEditView'

type Any = any
const ps = useDefsStore()
const toast = useToast()
const editable = computed(() => ps.isOwner && ps.writeOn)
const FIELDS = [
  ['maxMultiple', 'Max multiple of salary'],
  ['maxMonths', 'Max months'],
  ['maxInstallmentPct', 'Max installment % of salary'],
  ['minServiceMonths', 'Min service months'],
] as const

const tableNow = computed(() => ps.norm.loanTable as Record<string, Record<string, number>>)
const rulesNow = computed(() => ps.norm.loanRules as { oneActive: boolean; coolOffDays: number; interestPct: number })
const orderNow = computed(() => ps.norm.deductionOrder as string[])

interface Draft { rows: Record<string, Record<string, string>>; one: boolean; cool: string; int: string; order: string[] }
function fresh(): Draft {
  const rows: Draft['rows'] = {}
  for (const g of PPE_GRADES) rows[g] = Object.fromEntries(FIELDS.map(([k]) => [k, String(tableNow.value[g][k])]))
  return { rows, one: rulesNow.value.oneActive, cool: String(rulesNow.value.coolOffDays), int: String(rulesNow.value.interestPct), order: [...orderNow.value] }
}
const draft = ref<Draft>(fresh())
watch(() => ps.doc, () => { draft.value = fresh() })

const reason = ref('')
const msg = ref('')
const msgKind = ref<'' | 'err' | 'ok'>('')
const busy = ref(false)

const tableValue = () => Object.fromEntries(PPE_GRADES.map((g) => [g, Object.fromEntries(FIELDS.map(([k]) => [k, draftNum(draft.value.rows[g][k])]))]))
const rulesValue = () => ({ oneActive: draft.value.one, coolOffDays: draftNum(draft.value.cool), interestPct: draftNum(draft.value.int) })
/** The first error of each grade row (the rest of the table held at the saved values), with the grade's name in front, and the rules' own error. */
const rowErr = computed(() => {
  const out: Record<string, string> = {}
  const t = tableValue()
  for (const g of PPE_GRADES) {
    const r: Any = ppolValidate('loanTable', { ...tableNow.value, [g]: t[g] })
    if (!r.ok) out[g] = r.error
  }
  return out
})
const rulesErr = computed(() => {
  const r: Any = ppolValidate('loanRules', rulesValue())
  return r.ok ? '' : String(r.error)
})
const invalid = computed(() => Object.keys(rowErr.value).length > 0 || !!rulesErr.value)

const tableDirty = computed(() => JSON.stringify(ppolValidate('loanTable', tableValue()).value ?? null) !== JSON.stringify(tableNow.value))
const rulesDirty = computed(() => JSON.stringify((ppolValidate('loanRules', rulesValue()) as Any).value ?? null) !== JSON.stringify(rulesNow.value))
const orderDirty = computed(() => JSON.stringify(draft.value.order) !== JSON.stringify(orderNow.value))
const dirty = computed(() => tableDirty.value || rulesDirty.value || orderDirty.value)

function touch() { msg.value = ''; msgKind.value = '' }
const setCell = (g: string, k: string, v: string) => { draft.value = { ...draft.value, rows: { ...draft.value.rows, [g]: { ...draft.value.rows[g], [k]: v } } }; touch() }
const setRule = (k: 'cool' | 'int', v: string) => { draft.value = { ...draft.value, [k]: v }; touch() }
const setOne = (v: boolean) => { draft.value = { ...draft.value, one: v }; touch() }
function move(i: number, d: -1 | 1) {
  const o = [...draft.value.order]
  const j = i + d
  if (j < 0 || j >= o.length) return
  ;[o[i], o[j]] = [o[j], o[i]]
  draft.value = { ...draft.value, order: o }
  touch()
}
async function save() {
  touch()
  const fail = (t: string) => void ((msg.value = t), (msgKind.value = 'err'))
  if (invalid.value) return fail(Object.values(rowErr.value)[0] || rulesErr.value)
  if (!dirty.value) return fail('No change.')
  if (!reason.value.trim()) return fail('Add a reason first.')
  const entries: Array<{ key: string; value: unknown; expectOld: string }> = []
  if (tableDirty.value) entries.push({ key: 'loanTable', value: tableValue(), expectOld: JSON.stringify(tableNow.value) })
  if (rulesDirty.value) entries.push({ key: 'loanRules', value: rulesValue(), expectOld: JSON.stringify(rulesNow.value) })
  if (orderDirty.value) entries.push({ key: 'deductionOrder', value: draft.value.order, expectOld: JSON.stringify(orderNow.value) })
  busy.value = true
  const r = await ps.saveEngine(entries, reason.value)
  busy.value = false
  if (!r.ok) return fail(r.message)
  toast(r.message)
  msg.value = r.message
  msgKind.value = 'ok'
  reason.value = ''
}
const hist = computed(() => ps.log.filter((l) => (LOAN_KEYS as readonly string[]).includes(l.policyKey)).slice(0, 8))
</script>

<template>
  <section class="kcard" data-testid="loan-limits">
    <div class="kch"><b>Loan table and rules</b></div>
    <div class="kcb">
      <p class="muted" style="margin: 0 0 8px; font-size: 12.5px">What each grade may borrow, and how loans behave.</p>
      <div v-if="!ps.isOwner" class="bn blue" role="status" data-testid="loans-ro"><span>Read only. Only an owner can change loan limits and rules.</span></div>
      <div v-else-if="!ps.writeOn" class="bn blue" role="status" data-testid="loans-off"><span>Changing loan limits and rules is switched off until the switch is turned on (VITE_POLICY_WRITE). You can read everything. Use GRVY Ops, Policy Engine, for now.</span></div>

      <h4 style="margin: 8px 0 6px">Limits per grade</h4>
      <div class="tw"><table class="kt" style="min-width: 560px" data-testid="loan-table">
        <thead><tr><th scope="col">Grade</th><th v-for="f in FIELDS" :key="f[0]" scope="col" style="text-align: right">{{ f[1] }}</th></tr></thead>
        <tbody>
          <tr v-for="g in PPE_GRADES" :key="g" :data-loan-row="g">
            <td><b>{{ g }}</b></td>
            <td v-for="f in FIELDS" :key="f[0]" style="text-align: right">
              <input v-if="editable" class="inp" style="width: 84px; text-align: right" inputmode="decimal" :aria-label="g + ' ' + f[1]" :aria-invalid="rowErr[g] ? 'true' : undefined" :data-lt="g + ':' + f[0]" :value="draft.rows[g][f[0]]" @input="setCell(g, f[0], ($event.target as HTMLInputElement).value)" />
              <span v-else>{{ f[0] === 'maxMultiple' ? tableNow[g][f[0]] + ' x' : f[0] === 'maxInstallmentPct' ? tableNow[g][f[0]] + '%' : tableNow[g][f[0]] }}</span>
            </td>
          </tr>
        </tbody>
      </table></div>
      <div v-if="editable && Object.keys(rowErr).length" class="se-err" role="alert" data-testid="loan-row-errors"><div v-for="(e, g) in rowErr" :key="g">{{ e }}</div></div>

      <div class="sc-pol" style="margin-top: 12px">
        <section class="kcard" data-testid="loan-rules">
          <div class="kch"><b>Loan rules</b></div>
          <div class="kcb">
            <template v-if="editable">
              <label style="display: flex; gap: 8px; align-items: center; margin-bottom: 10px"><input type="checkbox" data-rule="one" :checked="draft.one" @change="setOne(($event.target as HTMLInputElement).checked)" /> One active loan at a time</label>
              <div class="kf" style="margin-bottom: 10px"><label for="lt-cool">Cool-off days after a loan is cleared</label><input id="lt-cool" class="inp" inputmode="numeric" data-rule="cool" :value="draft.cool" @input="setRule('cool', ($event.target as HTMLInputElement).value)" /></div>
              <div class="kf"><label for="lt-int">Interest percent (0 means none)</label><input id="lt-int" class="inp" inputmode="decimal" data-rule="int" :value="draft.int" @input="setRule('int', ($event.target as HTMLInputElement).value)" /></div>
              <div v-if="rulesErr" class="se-err" role="alert" data-testid="loan-rules-error">{{ rulesErr }}</div>
            </template>
            <p v-else style="margin: 0" data-testid="loan-rules-ro">One active loan at a time: {{ rulesNow.oneActive ? 'Yes' : 'No' }}. Cool-off {{ rulesNow.coolOffDays }} days. Interest {{ rulesNow.interestPct }}%.</p>
          </div>
        </section>
        <section class="kcard" data-testid="order">
          <div class="kch"><b>Deduction order</b></div>
          <div class="kcb">
            <ol style="margin: 0; padding-left: 18px">
              <li v-for="(k, i) in (editable ? draft.order : orderNow)" :key="k" :data-order="k" style="margin-bottom: 6px">
                {{ ORDER_LABEL[k] || k }}
                <span v-if="editable" style="margin-left: 8px"><button class="btn out sm" type="button" :data-up="k" :disabled="i === 0" @click="move(i, -1)">Up</button> <button class="btn out sm" type="button" :data-down="k" :disabled="i === draft.order.length - 1" @click="move(i, 1)">Down</button></span>
              </li>
            </ol>
            <p class="muted" style="margin: 8px 0 0; font-size: 12.5px">Taken from pay in this order. If pay runs out, the rest waits for next cycle.</p>
          </div>
        </section>
      </div>

      <template v-if="editable">
        <div class="kform" style="grid-template-columns: 1fr; margin-top: 12px"><div class="kf"><label for="lt-reason">Reason (required, saved in the change history)*</label><textarea id="lt-reason" v-model="reason" class="inp" rows="2" maxlength="300" placeholder="Why are the limits or rules changing?" data-testid="loans-reason" /></div></div>
        <div style="display: flex; gap: 10px; align-items: center; margin-top: 8px"><button class="btn pri" type="button" data-testid="loans-save" :disabled="busy || invalid" @click="save">Save</button><span v-if="msg" :class="msgKind === 'err' ? 'se-err' : 'muted'" :role="msgKind === 'err' ? 'alert' : 'status'" data-testid="loans-msg">{{ msg }}</span></div>
      </template>

      <h4 style="margin: 16px 0 6px">Change history</h4>
      <ul v-if="hist.length" style="margin: 0; padding-left: 18px" data-testid="loans-history"><li v-for="h in hist" :key="h._id"><b>{{ histWhat(h) }}</b><br /><small class="muted">{{ h.changedBy }}, {{ histWhen(h.changedAt) }}. Reason: {{ h.reason }}</small></li></ul>
      <p v-else class="muted" style="margin: 0; font-size: 12.5px" data-testid="loans-history-empty">No changes yet.</p>
    </div>
  </section>
</template>

<script setup lang="ts">
// My loan (worker): the person's own loan(s), read only: status, what is left, the monthly deduction and the months left. The query is the store layer's own-records plan
// (employeeId == this person); the rules patch (worker-read-rules) is what lets a login read its own loans. Refused or not published yet = a calm card, never a broken page.
import { computed, onMounted } from 'vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { useLoansStore, type LoanRow } from '@/stores/loans'
import { pkr } from '@/logic/payslip'

const ls = useLoansStore()
onMounted(() => void ls.loadMine())
const THEME: Record<string, [string, string]> = { active: ['Active', 'green'], pending: ['Waiting for approval', 'amber'], completed: ['Completed', 'gray'], paused: ['Paused', 'violet'], rejected: ['Not approved', 'red'] }
const rows = computed(() => ls.myRows)
const left = (l: LoanRow) => ls.left(l)
const monthsLeft = (l: LoanRow) => ((l.monthlyDeduction || 0) > 0 && l.status !== 'completed' && l.status !== 'pending' && l.status !== 'rejected' ? Math.ceil(left(l) / (l.monthlyDeduction as number)) : null)
const done = (l: LoanRow) => (l.paymentHistory || []).length
</script>

<template>
  <div class="pgw" data-testid="loans-self">
    <div v-if="ls.myStatus === 'idle' || ls.myStatus === 'loading'" class="muted">Loading your loan.</div>
    <NeedsRules v-else-if="ls.myStatus === 'denied'" title="Your loan cannot be shown here yet" text="Loans for your own login need a rules update first. Ask HR where your loan stands." />
    <div v-else-if="ls.myStatus === 'error'" class="bn red" role="alert"><span>Could not load your loan. Check your connection and try again.</span></div>
    <template v-else>
      <div class="sc-list" data-testid="my-loans">
        <article v-for="l in rows" :key="l._id" class="sc-ac" :data-loan="l._id">
          <div class="h"><b>Loan</b><span class="sp" /><span class="pill" :class="(THEME[l.status] || ['', 'gray'])[1]" data-testid="my-loan-status">{{ (THEME[l.status] || [l.status])[0] }}</span></div>
          <div><span class="muted" style="font-size: 11px; letter-spacing: 0.1em; font-weight: 700">{{ l.status === 'pending' ? 'REQUESTED' : 'REMAINING' }}</span><div class="sc-big" data-testid="my-loan-left">{{ pkr(l.status === 'pending' ? l.totalAmount || 0 : left(l)) }}</div></div>
          <div class="sc-g2">
            <span><small>Monthly deduction</small><span data-testid="my-loan-monthly">{{ (l.monthlyDeduction || 0) > 0 ? pkr(l.monthlyDeduction || 0) : 'Not fixed' }}</span></span>
            <span><small>Months left</small><span data-testid="my-loan-months">{{ monthsLeft(l) ?? '-' }}</span></span>
            <span><small>Paid so far</small>{{ done(l) }}<template v-if="l.totalMonths"> of {{ l.totalMonths }}</template> months</span>
            <span><small>Ends</small>{{ l.endMonth || '-' }}</span>
          </div>
        </article>
        <section v-if="!rows.length" class="kcard"><div class="kcb"><div class="emp"><b>No loan</b><p>You have no loan right now.</p></div></div></section>
      </div>
    </template>
  </div>
</template>

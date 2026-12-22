<script setup lang="ts">
// The leave rules in plain words for a worker (My leave, and the rules visible before leave opens). Built from the live settings by logic/leaveWords.ts, never typed numbers.
// English and اردو (the Urdu is an unreviewed draft). The toggle only changes the words on this card.
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import type { LeavePolicy } from '@/logic/leave'
import { ruleWords, type Lang } from '@/logic/leaveWords'
import { PAID_TYPES } from '@/logic/leaveBoard'

const props = defineProps<{ pol: LeavePolicy; today: string; join?: string }>()
const lang = ref<Lang>('en')
const L = computed(() => ruleWords(props.pol, lang.value, props.today, props.join || ''))
const ur = computed(() => lang.value === 'ur')
</script>

<template>
  <section class="la-card" data-testid="how-leave-works">
    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap">
      <h3 :lang="lang" :dir="ur ? 'rtl' : 'ltr'" style="margin: 0">{{ L.title }}</h3>
      <div class="la-lang" role="group" aria-label="Language">
        <button type="button" lang="en" :aria-pressed="!ur" data-testid="lang-en" @click="lang = 'en'">English</button>
        <button type="button" lang="ur" :aria-pressed="ur" data-testid="lang-ur" @click="lang = 'ur'">اردو</button>
      </div>
    </div>
    <div class="la-words" :lang="lang" :dir="ur ? 'rtl' : 'ltr'" style="margin-top: 12px">
      <p class="la-sub" style="margin: 0">{{ L.intro }}</p>
      <p style="margin: 0; font-weight: 600; font-size: 13.5px" data-testid="words-year">{{ L.year }}</p>
      <div class="la-eyebrow">{{ L.days }}</div>
      <div v-if="L.annualLine" class="la-note" role="status" data-testid="annual-starts"><Icon name="cal" :size="16" /><b>{{ L.annualLine }}</b></div>
      <div class="la-g3">
        <div v-for="t in PAID_TYPES.filter((x) => x !== 'annual' || !L.annualLine)" :key="t" class="la-tile" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})` }">
          <div class="tn"><span class="la-sw" /> {{ L.tn[t] }}</div>
          <div class="big la-num">{{ pol.allowance[t] ?? 0 }}<small>{{ L.perYear }}</small></div>
          <div class="la-sub" style="margin: 0">{{ L.tx[t] }}</div>
        </div>
      </div>
      <div class="la-eyebrow">{{ L.rulesH }}</div>
      <div class="la-rules">
        <div v-for="r in L.rows" :key="r.h" class="la-rule"><div class="ico"><Icon :name="r.ico" :size="17" /></div><div><b>{{ r.h }}</b><span v-for="(p, i) in r.p" :key="i">{{ p }}</span></div></div>
      </div>
    </div>
  </section>
</template>

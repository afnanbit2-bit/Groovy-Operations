<script setup lang="ts">
// "As candidates see it": the posting drawn from the form (mock: pjPreview). Pure display; the description is turned into structured blocks (no v-html).
import { computed } from 'vue'
import RichText from './RichText.vue'
import * as R from '@/logic/recruitment'
import { fmtDate } from '@/logic/format'
import { todayKarachi } from '@/logic/leave'

const props = defineProps<{ d: R.JobForm }>()
const resp = computed(() => props.d.resp.filter((x) => x.trim()))
const meta = computed(() => [props.d.dept, props.d.loc, props.d.emp, props.d.wp].filter(Boolean).join(' · '))
const vac = computed(() => parseInt(props.d.vac, 10) || 0)
const today = todayKarachi()
</script>

<template>
  <div class="rc-pv">
    <div class="rc-pt"><span class="rc-logo">G</span><div><b>Groovy</b><small>Karachi, Pakistan</small></div></div>
    <h3>{{ d.title.trim() || 'Job title' }}</h3>
    <div class="rc-pm">{{ meta || 'Department · Location' }}</div>
    <div class="rc-pp"><span v-if="d.urgent" class="pill red">Urgent hiring</span><span class="pill blue">{{ vac }}{{ vac === 1 ? ' vacancy' : ' vacancies' }}</span><span v-if="d.payType === 'Piece rate'" class="pill violet">Piece rate</span></div>
    <div class="rc-ps">{{ R.salaryText(d.salMin, d.salMax) }}</div>
    <small class="rc-pn">Posted {{ fmtDate(today) }}{{ d.close ? ' · Closes ' + fmtDate(d.close) : '' }}{{ d.start ? ' · Starts ' + fmtDate(d.start) : '' }}</small>
    <div class="rc-pb"><button class="btn pri sm" type="button" disabled>Apply now</button><button class="btn out sm" type="button" disabled>Save</button></div>
    <h4>About the job</h4>
    <RichText v-if="d.desc.trim()" :text="d.desc" />
    <span v-else class="muted">The description appears here.</span>
    <template v-if="resp.length"><h4>Key responsibilities</h4><ul><li v-for="x in resp" :key="x">{{ x }}</li></ul></template>
    <h4>Requirements</h4>
    <div class="rc-kv"><span>Education</span><span>{{ d.edu }}</span></div>
    <div class="rc-kv"><span>Experience</span><span>{{ R.expText(d.expMin, d.expMax) }}</span></div>
    <h4>Must-have skills</h4>
    <div v-if="d.must.length" class="rc-pc"><span v-for="x in d.must" :key="x">{{ x }}</span></div><span v-else class="muted">None yet</span>
    <h4>Nice to have</h4>
    <div v-if="d.nice.length" class="rc-pc"><span v-for="x in d.nice" :key="x">{{ x }}</span></div><span v-else class="muted">None yet</span>
    <h4>Languages and machines</h4>
    <div v-if="d.langs.length + d.machines.length" class="rc-pc"><span v-for="x in d.langs.concat(d.machines)" :key="x">{{ x }}</span></div><span v-else class="muted">None yet</span>
    <h4>Benefits</h4>
    <div v-if="d.benefits.length || d.ot" class="rc-pc"><span v-for="x in d.benefits.concat(d.ot ? ['Overtime paid'] : [])" :key="x">{{ x }}</span></div><span v-else class="muted">None yet</span>
    <h4>Hiring process</h4>
    <ol v-if="d.rounds.length" class="rc-rd"><li v-for="(x, i) in d.rounds" :key="i">{{ x }}</li></ol><span v-else class="muted">No rounds yet</span>
  </div>
</template>

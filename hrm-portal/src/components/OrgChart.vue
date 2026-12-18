<script setup lang="ts">
// Org chart: fills its container, pan and zoom with panzoom (MIT), layout from d3-hierarchy (ISC) done in logic/orgchart.ts, cards are
// HTML like the mock. A tap (not a drag) on a card opens that person's public profile. Look and feel from portal-mock/views-core.js.
import { computed, onBeforeUnmount, onMounted, ref, watch, nextTick } from 'vue'
import createPanZoom, { type PanZoom } from 'panzoom'
import { useRouter } from 'vue-router'
import PAvatar from './PAvatar.vue'
import GradeBadge from './GradeBadge.vue'
import Icon from './Icon.vue'
import { NODE_H, NODE_W, linkPath, type OrgLayout } from '@/logic/orgchart'

const props = defineProps<{ layout: OrgLayout; meId: string[] }>()
const router = useRouter()
const PAD = 30
const vp = ref<HTMLElement | null>(null)
const canvas = ref<HTMLElement | null>(null)
let pz: PanZoom | null = null
let down: { x: number; y: number } | null = null

const cw = computed(() => props.layout.width + PAD * 2)
const ch = computed(() => props.layout.height + PAD * 2)
const isMe = (id: string, emp: string, user: string) => props.meId.some((m) => m && (m === id || m === emp || m === user))

function fit() {
  const el = vp.value
  if (!el || !pz) return
  const W = el.clientWidth || 800
  const H = el.clientHeight || 500
  let k = Math.min((W - 32) / cw.value, (H - 32) / ch.value)
  k = Math.max(W < 480 ? 0.5 : 0.5, Math.min(1.35, k))
  pz.zoomAbs(0, 0, k)
  pz.moveTo(W / 2 - (cw.value / 2) * k, H / 2 - (ch.value / 2) * k)
}
function zoom(f: number) {
  const el = vp.value
  if (!el || !pz) return
  pz.smoothZoom(el.clientWidth / 2, el.clientHeight / 2, f)
}
function setup() {
  pz?.dispose()
  pz = null
  if (!canvas.value || !vp.value) return
  pz = createPanZoom(canvas.value, { maxZoom: 2.5, minZoom: 0.3, zoomDoubleClickSpeed: 1, smoothScroll: false, bounds: false, transformOrigin: { x: 0, y: 0 } })
  fit()
}
function open(id: string) {
  void router.push('/public-profile/' + encodeURIComponent(id))
}
function onDown(e: PointerEvent) {
  down = { x: e.clientX, y: e.clientY }
}
function onClickNode(e: MouseEvent, id: string) {
  // A drag ends in a click on whatever is under the pointer; only a real tap opens the profile.
  if (down && Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 6) return
  open(id)
}
onMounted(() => nextTick(setup))
watch(() => props.layout, () => nextTick(setup))
onBeforeUnmount(() => pz?.dispose())
</script>

<template>
  <div ref="vp" class="orgvp full" aria-label="Org chart" data-testid="orgchart" @pointerdown.capture="onDown">
    <div ref="canvas" class="orgc" :style="{ width: cw + 'px', height: ch + 'px' }">
      <svg class="lines" :viewBox="`0 0 ${cw} ${ch}`" aria-hidden="true">
        <g :transform="`translate(${PAD} ${PAD})`"><path v-for="l in layout.links" :key="l.from + l.to" :d="linkPath(l)" /></g>
      </svg>
      <div
        v-for="n in layout.nodes"
        :key="n.person.id"
        class="onode"
        :class="{ me: isMe(n.person.id, n.person.empId, n.person.username) }"
        role="link"
        tabindex="0"
        :data-p="n.person.id"
        :aria-label="`${n.person.name}, ${n.person.title}. Open public profile`"
        :style="{ left: n.x + PAD + 'px', top: n.y + PAD + 'px', width: NODE_W + 'px', height: NODE_H + 'px' }"
        @click="onClickNode($event, n.person.id)"
        @keydown.enter.prevent="open(n.person.id)"
        @keydown.space.prevent="open(n.person.id)"
      >
        <PAvatar :name="n.person.name" :size="30" :photo="n.person.photoUrl" />
        <span class="who"><b>{{ n.person.name }}</b><small>{{ n.person.title }}</small></span>
        <GradeBadge :grade="n.person.grade" :size="24" />
      </div>
    </div>
    <div class="orgz" role="group" aria-label="Zoom" @pointerdown.stop>
      <button type="button" aria-label="Zoom out" @click="zoom(0.8)"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg></button>
      <button type="button" aria-label="Zoom in" @click="zoom(1.25)"><Icon name="plus" :size="16" /></button>
    </div>
  </div>
</template>

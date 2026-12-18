<script setup lang="ts">
// Grade badge: the locked Option A shield (P1 silver, P2 bronze, P3 gold, P4 purple animated border, P5 liquid chrome icy halo).
// Markup is the mock's gradeBadgeHTML(grade, size) (portal-mock/kit.js) and the art lives in GradeSprite (mounted once in the shell).
// A person with no readable stored grade gets NO badge (never a guessed one).
import { computed } from 'vue'
import { gradeNumber, GRADE_TIPS } from '@/logic/grade'

const props = withDefaults(defineProps<{ grade: unknown; size?: number; focal?: boolean; self?: boolean }>(), { size: 24, focal: false, self: false })
const n = computed(() => gradeNumber(props.grade))
const s = computed(() => Math.round(props.size))
const label = computed(() => (n.value ? `Grade P${n.value}: ${GRADE_TIPS[n.value][1]}` : ''))
</script>

<template>
  <span
    v-if="n"
    class="gb"
    :class="'gb' + n"
    :style="{ '--s': s + 'px' }"
    role="img"
    tabindex="0"
    :data-g="n"
    :data-focal="focal ? '1' : '0'"
    :data-self="self ? '1' : '0'"
    :aria-label="label"
    data-testid="grade-badge"
  >
    <template v-if="n === 5">
      <i class="h1" /><i class="h2" />
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <g transform="translate(0 -1)">
          <use href="#lqArt" />
          <g clip-path="url(#lqClipR)"><rect class="lqsw" x="-30" y="-10" width="26" height="120" fill="url(#lqSw)" /></g>
        </g>
      </svg>
    </template>
    <template v-else>
      <i v-if="n === 4" class="ring" />
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <g transform="translate(0 -1)"><use :href="'#gb' + n" /></g>
      </svg>
    </template>
  </span>
</template>

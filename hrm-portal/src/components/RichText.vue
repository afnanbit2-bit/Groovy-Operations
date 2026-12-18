<script setup lang="ts">
// The job description: `**bold**` and `- bullet` lines drawn as plain elements (no v-html, so typed text can never become markup).
import { computed } from 'vue'
import { richBlocks } from '@/logic/recruitment'

const props = defineProps<{ text: string }>()
const blocks = computed(() => richBlocks(props.text))
</script>

<template>
  <div class="rc-rich">
    <template v-for="(b, i) in blocks" :key="i">
      <p v-if="b.kind === 'p'"><template v-for="(p, j) in b.parts" :key="j"><b v-if="p.b">{{ p.t }}</b><template v-else>{{ p.t }}</template></template></p>
      <ul v-else><li v-for="(it, k) in b.items" :key="k"><template v-for="(p, j) in it" :key="j"><b v-if="p.b">{{ p.t }}</b><template v-else>{{ p.t }}</template></template></li></ul>
    </template>
  </div>
</template>

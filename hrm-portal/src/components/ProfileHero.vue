<script setup lang="ts">
// One hero for My Profile and the public profile (mock: heroHTML in portal-mock/views-core.js): banner gradient, photo, name, grade
// badge, role line, about, "ask me about" chips, facts list. The badge is FOCAL here, so it carries the tooltip.
import { computed } from 'vue'
import PAvatar from './PAvatar.vue'
import GradeBadge from './GradeBadge.vue'
import { bannerCss, type Banner } from '@/logic/profile'

const props = defineProps<{
  name: string
  role: string
  grade: number | null
  status?: string
  about: string
  emptyBio?: string
  askMe: string[]
  banner: Banner | null
  photo: string
  facts: Array<[string, string]>
  self: boolean
}>()
const cover = computed(() => bannerCss(props.banner))
</script>

<template>
  <section class="card hero" aria-label="Profile" data-testid="hero">
    <div class="cover" :style="cover ? { background: cover } : undefined" data-testid="hero-cover" />
    <div class="body">
      <PAvatar :name="name" :size="96" :photo="photo" />
      <div class="info">
        <div class="nameline">
          <h2 data-testid="hero-name">{{ name }}</h2>
          <GradeBadge :grade="grade" :size="44" focal :self="self" />
          <span v-if="status" class="pill green">{{ status }}</span>
        </div>
        <div class="role">{{ role }}</div>
        <p v-if="about" class="hbio" data-testid="hero-about">{{ about }}</p>
        <p v-else-if="emptyBio" class="hbio empty">{{ emptyBio }}</p>
        <div v-if="askMe.length" class="hask">
          <span>Ask me about</span><span v-for="t in askMe" :key="t" class="askc">{{ t }}</span>
        </div>
        <div class="facts">
          <div v-for="f in facts" :key="f[0]" class="fr"><span>{{ f[0] }}</span><span>{{ f[1] }}</span></div>
        </div>
      </div>
    </div>
    <div v-if="$slots.acts" class="acts"><slot name="acts" /></div>
  </section>
</template>

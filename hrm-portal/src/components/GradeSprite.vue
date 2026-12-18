<script setup lang="ts">
import { GRADE_SPRITE } from './gradeSprite'
</script>

<template>
  <!-- static, own content copied from the mock; no user data goes through v-html -->
  <div class="gb-sprite" aria-hidden="true" v-html="GRADE_SPRITE" />
</template>

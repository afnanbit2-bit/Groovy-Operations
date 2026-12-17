<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { findItem } from '@/nav'
const route = useRoute()
const item = computed(() => findItem(String(route.params.id)))
</script>

<template>
  <div class="pg" data-testid="stub">
    <div class="card pad">
      <template v-if="item">
        <h2>{{ item.title }}</h2>
        <p class="muted">Not built yet ({{ item.phase }}). This screen is still in GRVY Ops.</p>
      </template>
      <template v-else>
        <h2>Page not found</h2>
        <p class="muted">There is no screen at this address. <router-link to="/home">Go to Home</router-link></p>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
// Shift Requests. Not a worker screen: a shift change goes through the Kiosk. For owners and managers there is no shift-requests collection
// in the data yet, so this says so plainly instead of drawing a screen over nothing.
import NeedsRules from '@/components/NeedsRules.vue'
</script>

<template>
  <div class="pgw" data-testid="shift-requests">
    <NeedsRules title="Nothing to show yet" text="Shift changes are asked for at the Kiosk and handled under Kiosk Requests. There is no separate shift-request collection in the data, so this screen has nothing to list until one is designed." />
  </div>
</template>

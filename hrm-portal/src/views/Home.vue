<script setup lang="ts">
import { useSession } from '@/auth/session'
const session = useSession()
</script>

<template>
  <div class="pg" data-testid="home">
    <div class="card pad">
      <h2>Welcome, {{ session.name.value }}</h2>
      <p class="muted">
        This is the GRVY HRM portal shell (Phase 0). The screens in the sidebar are placeholders; nothing here reads or changes
        employee, attendance or payroll data yet. Everything you do for HR today stays in GRVY Ops.
      </p>
      <div class="meta">
        <span class="pill blue" data-testid="home-role">Viewing as {{ session.role.value }}</span>
        <span class="pill gray">Role from {{ session.source.value === 'claims' ? 'sign-in token' : session.source.value === 'userdefs' ? 'GRVY Ops account list' : session.source.value === 'dev' ? 'simulation (localhost)' : 'unknown' }}</span>
      </div>
    </div>
  </div>
</template>

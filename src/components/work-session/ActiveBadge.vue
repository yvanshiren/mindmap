<script setup lang="ts">
import { computed } from 'vue'

import { useSessionStore } from '@/stores/session'

const props = defineProps<{ taskId: string }>()
const session = useSessionStore()

const active = computed(() => session.activeSession?.taskId === props.taskId)
</script>

<template>
  <span v-if="active" class="active-badge" data-testid="active-badge">
    <span class="pulse-dot"></span>
    记录中
  </span>
</template>

<style scoped>
.active-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border: 1px solid #bbf7d0;
  border-radius: 999px;
  color: #15803d;
  background: #f0fdf4;
  font-size: 10px;
  font-weight: 700;
}

.pulse-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #22c55e;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.14);
}
</style>

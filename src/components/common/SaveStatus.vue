<script setup lang="ts">
import { computed } from 'vue'

import { useTasksStore } from '@/stores/tasks'

const emit = defineEmits<{ retry: [] }>()
const tasks = useTasksStore()

const label = computed(() => {
  switch (tasks.saveStatus) {
    case 'saving':
      return '保存中'
    case 'saved':
      return '已保存'
    case 'error':
      return '未保存·重试'
    case 'conflict':
      return '已被其他设备修改'
    default:
      return '自动保存'
  }
})

const retryable = computed(() => tasks.saveStatus === 'error')
</script>

<template>
  <button
    class="save-status"
    :class="tasks.saveStatus"
    type="button"
    :disabled="!retryable"
    data-testid="save-status"
    @click="emit('retry')"
  >
    <span v-if="tasks.saveStatus === 'saving'" class="status-dot spinning"></span>
    <span v-else class="status-dot"></span>
    {{ label }}
  </button>
</template>

<style scoped>
.save-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 10px;
  border: 1px solid #e2e8f0;
  border-radius: 999px;
  color: #64748b;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 5px 16px rgba(15, 23, 42, 0.07);
  font-size: 11px;
  font-weight: 600;
  cursor: default;
}

.save-status.error {
  color: #b91c1c;
  border-color: #fecaca;
  background: #fef2f2;
  cursor: pointer;
}

.save-status.conflict {
  color: #b45309;
  border-color: #fde68a;
  background: #fffbeb;
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #22c55e;
}

.saving .status-dot,
.idle .status-dot {
  background: #94a3b8;
}

.error .status-dot {
  background: #ef4444;
}

.conflict .status-dot {
  background: #f59e0b;
}

.spinning {
  background: transparent;
  border: 2px solid #bfdbfe;
  border-top-color: #2563eb;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>

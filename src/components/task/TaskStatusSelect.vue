<script setup lang="ts">
import { useSessionStore } from '@/stores/session'
import type { TaskNode, TaskStatus } from '@/types/domain'

const props = defineProps<{ task: TaskNode }>()
const session = useSessionStore()

const options: Array<{ value: TaskStatus; label: string }> = [
  { value: 'todo', label: '待办' },
  { value: 'in_progress', label: '进行中' },
  { value: 'completed', label: '已完成' },
  { value: 'on_hold', label: '已暂缓' },
]

function handleChange(value: TaskStatus) {
  void session.setStatus(props.task.id, value)
}
</script>

<template>
  <el-select
    :model-value="task.status"
    :disabled="session.loading"
    class="status-select"
    data-testid="task-status-select"
    @change="handleChange"
  >
    <el-option
      v-for="option in options"
      :key="option.value"
      :label="option.label"
      :value="option.value"
    />
  </el-select>
</template>

<style scoped>
.status-select {
  width: 118px;
}
</style>

<script setup lang="ts">
import { computed } from 'vue'

import { useSessionStore } from '@/stores/session'
import type { TaskNode } from '@/types/domain'

const props = defineProps<{ task: TaskNode }>()
const session = useSessionStore()

const active = computed(() => session.activeSession?.taskId === props.task.id)

async function toggle() {
  if (active.value) {
    await session.pause(props.task.id)
  } else {
    await session.start(props.task)
  }
}
</script>

<template>
  <el-button
    class="start-pause-button"
    :type="active ? 'warning' : 'primary'"
    :loading="session.loading"
    data-testid="start-pause-button"
    @click="toggle"
  >
    {{ active ? '暂停' : '开始' }}
  </el-button>
</template>

<style scoped>
.start-pause-button {
  width: 100%;
  font-weight: 650;
}
</style>

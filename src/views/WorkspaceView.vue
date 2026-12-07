<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, watch } from 'vue'

import AppShell from '@/components/layout/AppShell.vue'
import MindMapCanvas from '@/components/mindmap/MindMapCanvas.vue'
import { useMapsStore } from '@/stores/maps'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import type { TaskMapLayout } from '@/types/domain'

const maps = useMapsStore()
const session = useSessionStore()
const tasks = useTasksStore()

const currentMap = computed(() => maps.list.find((map) => map.id === maps.currentId) ?? null)

async function handleLayoutChange(layout: TaskMapLayout) {
  const map = currentMap.value
  if (!map || map.layout === layout) {
    return
  }

  try {
    await maps.setLayout(map.id, layout)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存空间布局失败')
  }
}

watch(
  () => maps.currentId,
  async (mapId) => {
    if (mapId) {
      await tasks.load(mapId, currentMap.value?.revision ?? 0)
      await session.refreshActive()
    } else {
      tasks.clear()
    }
  },
  { immediate: true },
)

onMounted(() => {
  session.init()
})
</script>

<template>
  <AppShell>
    <section class="workspace-page">
      <div class="canvas-panel">
        <MindMapCanvas
          :layout="currentMap?.layout ?? 'right'"
          @layout-change="handleLayoutChange"
        />
      </div>
    </section>
  </AppShell>
</template>

<style scoped>
.workspace-page {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.canvas-panel {
  min-height: 0;
  flex: 1;
  overflow: hidden;
  background: #fff;
}
</style>

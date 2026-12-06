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
      <header class="workspace-heading">
        <div>
          <p class="eyebrow">TASK SPACE</p>
          <h1>{{ currentMap?.title ?? '任务空间' }}</h1>
          <p>编辑任务树，结构变化会自动保存。</p>
        </div>
        <span v-if="currentMap" class="edit-badge">可编辑</span>
      </header>

      <el-alert
        v-if="tasks.error"
        class="workspace-error"
        type="error"
        :closable="false"
        :title="tasks.error"
      />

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
  height: calc(100vh - 132px);
  min-height: 520px;
  display: flex;
  flex-direction: column;
}

.workspace-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 20px;
}

.eyebrow {
  margin: 0 0 7px;
  color: #2563eb;
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.15em;
}

.workspace-heading h1 {
  margin: 0;
  color: #0f172a;
  font-size: clamp(26px, 3vw, 34px);
  font-weight: 720;
  letter-spacing: -0.04em;
}

.workspace-heading p:last-child {
  margin: 7px 0 0;
  color: #64748b;
  font-size: 13px;
}

.edit-badge {
  flex: 0 0 auto;
  padding: 5px 9px;
  border: 1px solid #dbeafe;
  border-radius: 999px;
  color: #1d4ed8;
  background: #eff6ff;
  font-size: 10px;
  font-weight: 650;
}

.workspace-error {
  margin-bottom: 12px;
}

.canvas-panel {
  min-height: 0;
  flex: 1;
  overflow: hidden;
  border: 1px solid #e4e9f0;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 14px 40px rgba(15, 23, 42, 0.045);
}

@media (max-width: 899px) {
  .workspace-page {
    height: calc(100vh - 116px);
  }

  .workspace-heading {
    align-items: flex-start;
  }
}
</style>

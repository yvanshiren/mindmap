<script setup lang="ts">
import MindElixir, { type MindElixirData, type NodeObj } from 'mind-elixir'
import 'mind-elixir/style.css'
import { markRaw, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'

import { useTasksStore } from '@/stores/tasks'
import { toMindElixirData } from '@/utils/tree'

const tasks = useTasksStore()
const host = ref<HTMLDivElement | null>(null)
const mind = shallowRef<MindElixir | null>(null)
const renderError = ref('')

function handleSelection(nodes: NodeObj[]) {
  const selected = nodes[0]
  if (selected) {
    tasks.select(selected.id)
  }
}

function destroyMind() {
  const instance = mind.value
  if (!instance) {
    return
  }

  instance.bus.removeListener('selectNodes', handleSelection)
  instance.destroy()
  mind.value = null
}

async function renderTree(data: MindElixirData) {
  if (!host.value) {
    return
  }

  try {
    if (!mind.value) {
      const instance = markRaw(
        new MindElixir({
          el: host.value,
          direction: MindElixir.SIDE,
          editable: false,
          contextMenu: false,
          toolBar: false,
          keypress: false,
          allowUndo: false,
        }),
      )
      instance.bus.addListener('selectNodes', handleSelection)
      mind.value = instance

      const error = await instance.init(data)
      if (error) {
        throw error
      }
      if (mind.value !== instance) {
        instance.destroy()
      }
      return
    }

    mind.value.refresh(data)
  } catch (error) {
    renderError.value = error instanceof Error ? error.message : '思维导图渲染失败'
    destroyMind()
  }
}

watch(
  () => tasks.tree,
  async (tree) => {
    renderError.value = ''
    if (!tree) {
      destroyMind()
      return
    }

    await nextTick()
    await renderTree(toMindElixirData(tree))
  },
  { immediate: true, flush: 'post' },
)

onBeforeUnmount(destroyMind)
</script>

<template>
  <div class="mindmap-wrap" data-testid="mindmap-canvas">
    <div ref="host" class="mindmap-host"></div>

    <div v-if="!tasks.tree" class="canvas-overlay">
      <div class="empty-icon" aria-hidden="true">
        <span></span>
        <span></span>
        <span></span>
      </div>
      <p>创建或选择一个任务空间</p>
      <small>任务树会显示在这里。</small>
    </div>

    <div v-else-if="tasks.loading" class="canvas-loading" role="status">
      <span class="loading-dot"></span>
      加载任务树…
    </div>

    <div v-if="renderError" class="canvas-error" role="alert">
      {{ renderError }}
    </div>
  </div>
</template>

<style scoped>
.mindmap-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 480px;
  overflow: hidden;
  border-radius: 16px;
  background: #fff;
}

.mindmap-host {
  width: 100%;
  height: 100%;
  min-height: 480px;
  background:
    radial-gradient(#dce5ef 1px, transparent 1px), #fbfcfe;
  background-size: 22px 22px;
}

.canvas-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #334155;
  background: rgba(251, 252, 254, 0.9);
  text-align: center;
}

.empty-icon {
  width: 56px;
  height: 56px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  justify-content: center;
  padding: 13px;
  border: 1px solid #e2e8f0;
  border-radius: 15px;
  background: #fff;
}

.empty-icon span {
  height: 3px;
  border-radius: 99px;
  background: #cbd5e1;
}

.empty-icon span:nth-child(2) {
  width: 72%;
}

.empty-icon span:nth-child(3) {
  width: 48%;
}

.canvas-overlay p {
  margin: 17px 0 6px;
  font-size: 14px;
  font-weight: 650;
}

.canvas-overlay small {
  color: #94a3b8;
  font-size: 12px;
}

.canvas-loading {
  position: absolute;
  left: 50%;
  bottom: 20px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid #e2e8f0;
  border-radius: 999px;
  color: #475569;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 8px 22px rgba(15, 23, 42, 0.1);
  font-size: 12px;
  transform: translateX(-50%);
}

.loading-dot {
  width: 10px;
  height: 10px;
  border: 2px solid #bfdbfe;
  border-top-color: #2563eb;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

.canvas-error {
  position: absolute;
  right: 16px;
  bottom: 16px;
  left: 16px;
  padding: 10px 12px;
  border: 1px solid #fecaca;
  border-radius: 9px;
  color: #b91c1c;
  background: #fef2f2;
  font-size: 12px;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>

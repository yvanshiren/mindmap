<script setup lang="ts">
import MindElixir, { type MindElixirData, type NodeObj, type Topic } from 'mind-elixir'
import 'mind-elixir/style.css'
import {
  computed,
  markRaw,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue'

import SaveStatus from '@/components/common/SaveStatus.vue'
import { useStructureSync } from '@/composables/useStructureSync'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import type { TaskMapLayout } from '@/types/domain'
import { directionToLayout, layoutToDirection } from '@/utils/layout'
import { toMindElixirData } from '@/utils/tree'

const props = withDefaults(defineProps<{ layout?: TaskMapLayout }>(), {
  layout: 'right',
})
const emit = defineEmits<{ 'layout-change': [layout: TaskMapLayout] }>()

const tasks = useTasksStore()
const session = useSessionStore()
const {
  conflictOpen,
  reloading,
  attach,
  baseline,
  detach,
  retry,
  reloadConflict,
  copyConflictSnapshot,
  scheduleSync,
  hasUnsavedChanges,
} = useStructureSync()

const host = ref<HTMLDivElement | null>(null)
const mind = shallowRef<MindElixir | null>(null)
const renderError = ref('')
const removeConfirmOpen = ref(false)
const removeConfirmCount = ref(0)
const removeConfirmTitles = ref<string[]>([])
let pendingRemoveResolution: ((confirmed: boolean) => void) | null = null

const layoutOptions: Array<{ value: TaskMapLayout; label: string }> = [
  { value: 'right', label: '右侧' },
  { value: 'left', label: '左侧' },
  { value: 'even', label: '均匀' },
  { value: 'down', label: '向下' },
]

const activeTaskTitle = computed(() => {
  const taskId = session.activeSession?.taskId
  if (!taskId) {
    return ''
  }
  return tasks.taskById(taskId)?.title ?? session.activeTask?.title ?? '任务'
})

function applyLayout(layout: TaskMapLayout) {
  const instance = mind.value
  if (!instance) {
    return
  }

  const direction = layoutToDirection(layout)
  if (instance.direction !== direction) {
    instance.direction = direction
    instance.refresh()
    instance.scaleFit()
  }
}

function selectLayout(layout: TaskMapLayout) {
  applyLayout(layout)
  emit('layout-change', layout)
}

function handleDirectionChange(direction: number) {
  emit('layout-change', directionToLayout(direction))
}

function handleSelection(nodes: NodeObj[]) {
  const selected = nodes[0]
  if (selected) {
    tasks.select(selected.id)
  }
}

function requestRemoveConfirmation(topics: Topic[]): Promise<boolean> {
  if (topics.length === 0 || topics.some((topic) => !topic.nodeObj.parent)) {
    return Promise.resolve(false)
  }

  const selectedIds = new Set(topics.map((topic) => topic.nodeObj.id))
  const descendantIds = new Set<string>()

  const collect = (node: NodeObj) => {
    for (const child of node.children ?? []) {
      if (!selectedIds.has(child.id)) {
        descendantIds.add(child.id)
      }
      collect(child)
    }
  }
  topics.forEach((topic) => collect(topic.nodeObj))

  removeConfirmTitles.value = topics.map((topic) => topic.nodeObj.topic)
  removeConfirmCount.value = descendantIds.size
  removeConfirmOpen.value = true
  pendingRemoveResolution?.(false)

  return new Promise((resolve) => {
    pendingRemoveResolution = resolve
  })
}

function settleRemove(confirmed: boolean) {
  const resolve = pendingRemoveResolution
  pendingRemoveResolution = null
  removeConfirmOpen.value = false
  resolve?.(confirmed)
}

function handleKeydown(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey)) {
    return
  }
  const key = event.key.toLowerCase()
  if (key === 'z' || key === 'y') {
    scheduleSync()
  }
}

function handlePointerUp() {
  scheduleSync()
}

function handleBeforeUnload(event: BeforeUnloadEvent) {
  if (
    tasks.saveStatus === 'saving' ||
    tasks.saveStatus === 'error' ||
    hasUnsavedChanges()
  ) {
    event.preventDefault()
    event.returnValue = ''
  }
}

function destroyMind() {
  settleRemove(false)

  const instance = mind.value
  if (!instance) {
    return
  }

  instance.bus.removeListener('operation', scheduleSync)
  instance.bus.removeListener('selectNodes', handleSelection)
  instance.bus.removeListener('changeDirection', handleDirectionChange)
  instance.container.removeEventListener('keydown', handleKeydown)
  instance.container.removeEventListener('pointerup', handlePointerUp)
  detach()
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
          direction: layoutToDirection(props.layout),
          editable: true,
          contextMenu: false,
          toolBar: true,
          keypress: true,
          allowUndo: true,
          before: {
            removeNodes: requestRemoveConfirmation,
          },
        }),
      )
      instance.bus.addListener('operation', scheduleSync)
      instance.bus.addListener('selectNodes', handleSelection)
      instance.container.addEventListener('keydown', handleKeydown)
      instance.container.addEventListener('pointerup', handlePointerUp)
      mind.value = instance

      const error = await instance.init(data)
      if (error) {
        throw error
      }
      if (mind.value !== instance) {
        return
      }
      instance.bus.addListener('changeDirection', handleDirectionChange)
      attach(instance)
      instance.scaleFit()
      return
    }

    mind.value.refresh(data)
    mind.value.scaleFit()
    baseline()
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

watch(
  () => props.layout,
  (layout) => applyLayout(layout),
)

onMounted(() => {
  window.addEventListener('beforeunload', handleBeforeUnload)
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', handleBeforeUnload)
  destroyMind()
})
</script>

<template>
  <div
    class="mindmap-wrap"
    data-testid="mindmap-canvas"
    :data-direction="layout"
  >
    <div ref="host" class="mindmap-host"></div>

    <div v-if="tasks.tree" class="canvas-tools">
      <div class="layout-control" data-testid="layout-control" aria-label="布局">
        <span class="layout-label">布局</span>
        <button
          v-for="option in layoutOptions"
          :key="option.value"
          class="layout-option"
          :class="{ active: layout === option.value }"
          type="button"
          @click="selectLayout(option.value)"
        >
          {{ option.label }}
        </button>
      </div>
      <SaveStatus @retry="retry" />
    </div>

    <div v-if="session.activeSession" class="active-session-banner" data-testid="active-session-banner">
      <span class="active-session-dot"></span>
      正在记录：{{ activeTaskTitle }}
    </div>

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

    <el-dialog
      v-model="removeConfirmOpen"
      title="删除任务"
      width="420px"
      :close-on-click-modal="false"
      @closed="settleRemove(false)"
    >
      <p class="confirm-text">
        确定删除{{ removeConfirmTitles.length === 1 ? '该任务' : '选中的任务' }}「{{
          removeConfirmTitles.join('、')
        }}」？
      </p>
      <p v-if="removeConfirmCount > 0" class="confirm-warning">
        该任务及其 {{ removeConfirmCount }} 个子任务将一并移除。
      </p>
      <template #footer>
        <el-button @click="settleRemove(false)">取消</el-button>
        <el-button type="danger" @click="settleRemove(true)">删除</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="conflictOpen"
      title="结构保存冲突"
      width="460px"
      :show-close="false"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
    >
      <p class="confirm-text">
        云端已被其他设备修改。刷新会用云端版本替换本地画布，本地未保存改动将丢失。建议先复制本地快照。
      </p>
      <template #footer>
        <el-button @click="copyConflictSnapshot">复制本地快照</el-button>
        <el-button type="primary" :loading="reloading" @click="reloadConflict">刷新</el-button>
      </template>
    </el-dialog>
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

.mindmap-wrap :deep(.me-nodes:has(#input-box) .me-tpc.selected) {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
  outline: none !important;
}

.mindmap-wrap :deep(.me-nodes:has(#input-box) .me-parent:has(> .me-tpc.selected) .me-epd) {
  display: none !important;
}

.canvas-tools {
  position: absolute;
  top: 14px;
  right: 14px;
  z-index: 8;
  display: flex;
  align-items: center;
  gap: 8px;
}

.layout-control {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid #e2e8f0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 5px 16px rgba(15, 23, 42, 0.07);
}

.layout-label {
  padding: 0 5px;
  color: #94a3b8;
  font-size: 9px;
  font-weight: 700;
}

.layout-option {
  padding: 4px 7px;
  border: 0;
  border-radius: 999px;
  color: #64748b;
  background: transparent;
  font-size: 10px;
  cursor: pointer;
}

.layout-option:hover {
  color: #1d4ed8;
  background: #eff6ff;
}

.layout-option.active {
  color: #fff;
  background: #2563eb;
  font-weight: 650;
}

.active-session-banner {
  position: absolute;
  top: 14px;
  left: 14px;
  z-index: 8;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: calc(100% - 150px);
  padding: 7px 11px;
  overflow: hidden;
  border: 1px solid #bbf7d0;
  border-radius: 999px;
  color: #166534;
  background: rgba(240, 253, 244, 0.96);
  box-shadow: 0 5px 16px rgba(21, 128, 61, 0.08);
  font-size: 11px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.active-session-dot {
  width: 7px;
  height: 7px;
  flex: 0 0 7px;
  border-radius: 50%;
  background: #22c55e;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.14);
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

.confirm-text,
.confirm-warning {
  margin: 0;
  color: #475569;
  font-size: 14px;
  line-height: 1.65;
}

.confirm-warning {
  margin-top: 10px;
  color: #b45309;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>

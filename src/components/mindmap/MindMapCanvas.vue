<script setup lang="ts">
import MindElixir, { THEME, type MindElixirData, type NodeObj, type Topic } from 'mind-elixir'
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
import NodeContextMenu from '@/components/mindmap/NodeContextMenu.vue'
import { useStructureSync } from '@/composables/useStructureSync'
import { useMapsStore } from '@/stores/maps'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import { useUiStore } from '@/stores/ui'
import type { TaskMapLayout } from '@/types/domain'
import { directionToLayout, layoutToDirection } from '@/utils/layout'
import { toMindElixirData } from '@/utils/tree'

const props = withDefaults(defineProps<{ layout?: TaskMapLayout }>(), {
  layout: 'right',
})
const emit = defineEmits<{ 'layout-change': [layout: TaskMapLayout] }>()

const maps = useMapsStore()
const tasks = useTasksStore()
const session = useSessionStore()
const ui = useUiStore()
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
const currentScale = ref(1)
const treeRendered = ref(false)
const removeConfirmOpen = ref(false)
const removeConfirmCount = ref(0)
const removeConfirmTitles = ref<string[]>([])
let pendingRemoveResolution: ((confirmed: boolean) => void) | null = null
let resizeFitTimer: ReturnType<typeof setTimeout> | null = null
let resizeObserver: ResizeObserver | null = null
let renderSeq = 0

const CLICK_MOVE_THRESHOLD = 5

type CanvasPointerKind = 'blank' | 'node' | 'other'

let canvasPointer: {
  pointerId: number
  kind: CanvasPointerKind
  x: number
  y: number
  moved: boolean
} | null = null

const nodeMenu = ref({ open: false, x: 0, y: 0, mexId: '' })

const showCanvasLoading = computed(() => {
  if (renderError.value) {
    return false
  }
  if (!tasks.tree) {
    return tasks.loading || maps.loading
  }
  return !treeRendered.value
})

const nodeMenuActive = computed(() => {
  const task = tasks.selectedTask
  return !!task && session.activeSession?.taskId === task.id
})

let lastEditPointer: {
  x: number
  y: number
  isTopic: boolean
  topic: HTMLElement | null
} | null = null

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
    instance.toCenter()
    currentScale.value = instance.scaleVal
  }
}

function handleDirectionChange(direction: number) {
  emit('layout-change', directionToLayout(direction))
}

function handleScale(scale: number) {
  currentScale.value = scale
  closeNodeMenu()
}

function syncStatusAttributes() {
  if (!host.value || !tasks.tree) return
  const statusByMexId = new Map<string, string>()
  const walk = (node: typeof tasks.tree) => {
    if (!node) return
    statusByMexId.set(node.mexId, node.status)
    node.children.forEach(walk)
  }
  walk(tasks.tree)

  host.value.querySelectorAll<HTMLElement>('.me-tpc[data-nodeid]').forEach((topic) => {
    const nodeId = topic.dataset.nodeid ?? ''
    const mexId = nodeId.startsWith('me') ? nodeId.slice(2) : nodeId
    const status = statusByMexId.get(mexId)
    if (status) {
      topic.dataset.status = status
    }
  })
}

function placeCaretFromPoint(editor: HTMLElement, x: number, y: number, attempt = 0) {
  editor.focus()
  const caretDocument = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  }

  let range: Range | null = null
  if (caretDocument.caretRangeFromPoint) {
    range = caretDocument.caretRangeFromPoint(x, y)
  } else if (caretDocument.caretPositionFromPoint) {
    const position = caretDocument.caretPositionFromPoint(x, y)
    if (position) {
      range = document.createRange()
      range.setStart(position.offsetNode, position.offset)
      range.collapse(true)
    }
  }

  if (!range || !editor.contains(range.startContainer)) {
    if (attempt < 12) {
      window.setTimeout(() => placeCaretFromPoint(editor, x, y, attempt + 1), 16)
    }
    return
  }

  range.collapse(true)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

function handleEditPointerDown(event: PointerEvent) {
  const target = event.target as HTMLElement
  const topic = target.closest('.me-tpc') as HTMLElement | null
  lastEditPointer = {
    x: event.clientX,
    y: event.clientY,
    isTopic: !!topic && !target.closest('#input-box'),
    topic,
  }
}

function handleDoubleClickEdit() {
  if (!lastEditPointer?.isTopic) return
  const { x, y, topic } = lastEditPointer
  window.setTimeout(() => {
    let editor = host.value?.querySelector<HTMLElement>('#input-box')
    if (!editor && topic?.isConnected) {
      mind.value?.beginEdit(topic as Topic)
      editor = host.value?.querySelector<HTMLElement>('#input-box') ?? null
    }
    if (editor) placeCaretFromPoint(editor, x, y)
  }, 0)
}

const zoomPercent = computed(() => `${Math.round(currentScale.value * 100)}%`)

function zoomOut() {
  const instance = mind.value
  if (instance) instance.scale(instance.scaleVal - instance.scaleSensitivity)
}

function zoomIn() {
  const instance = mind.value
  if (instance) instance.scale(instance.scaleVal + instance.scaleSensitivity)
}

function fitToWindow() {
  const instance = mind.value
  if (!instance) return
  instance.scaleFit()
  instance.toCenter()
  currentScale.value = instance.scaleVal
}

function handleWheelZoom(event: WheelEvent) {
  const instance = mind.value
  if (!instance) return
  event.preventDefault()
  event.stopPropagation()
  const direction = event.deltaY > 0 ? -1 : 1
  const step = event.ctrlKey || event.metaKey ? instance.scaleSensitivity : 0.08
  instance.scale(instance.scaleVal + direction * step)
}

function scheduleResizeFit() {
  if (resizeFitTimer) clearTimeout(resizeFitTimer)
  resizeFitTimer = setTimeout(() => {
    resizeFitTimer = null
    fitToWindow()
  }, 150)
}

function closeNodeMenu() {
  if (nodeMenu.value.open) {
    nodeMenu.value = { ...nodeMenu.value, open: false }
  }
}

function handleCanvasMove() {
  closeNodeMenu()
  if (canvasPointer) {
    canvasPointer.moved = true
  }
}

function classifyCanvasPointerTarget(target: EventTarget | null): CanvasPointerKind {
  if (!(target instanceof Element)) {
    return 'other'
  }
  if (
    target.closest(
      '#input-box, .mind-elixir-toolbar, .mind-elixir-ghost, .me-epd, .svg-label, .topiclinks, .summary, .circle, button, a, [role="button"], [role="menuitem"]',
    )
  ) {
    return 'other'
  }
  if (target.closest('.me-tpc')) {
    return 'node'
  }
  if (
    target === mind.value?.container ||
    target.classList.contains('map-canvas') ||
    target.classList.contains('me-nodes')
  ) {
    return 'blank'
  }
  return 'other'
}

function handleCanvasPointerDown(event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) {
    canvasPointer = null
    return
  }
  canvasPointer = {
    pointerId: event.pointerId,
    kind: classifyCanvasPointerTarget(event.target),
    x: event.clientX,
    y: event.clientY,
    moved: false,
  }
}

function handleCanvasPointerMove(event: PointerEvent) {
  if (!canvasPointer || event.pointerId !== canvasPointer.pointerId || canvasPointer.moved) {
    return
  }
  const dx = event.clientX - canvasPointer.x
  const dy = event.clientY - canvasPointer.y
  if (dx * dx + dy * dy > CLICK_MOVE_THRESHOLD * CLICK_MOVE_THRESHOLD) {
    canvasPointer.moved = true
  }
}

function handleCanvasPointerUp(event: PointerEvent) {
  const pointer = canvasPointer
  canvasPointer = null
  if (!pointer || event.pointerId !== pointer.pointerId || pointer.moved) {
    return
  }
  if (event.pointerType === 'mouse' && event.button !== 0) {
    return
  }
  const dx = event.clientX - pointer.x
  const dy = event.clientY - pointer.y
  if (dx * dx + dy * dy > CLICK_MOVE_THRESHOLD * CLICK_MOVE_THRESHOLD) {
    return
  }

  if (pointer.kind === 'node') {
    if (tasks.selectedTask) {
      ui.setDetailPanelCollapsed(false)
    }
    return
  }

  if (pointer.kind === 'blank' && tasks.selectedTask && !ui.detailPanelCollapsed) {
    ui.setDetailPanelCollapsed(true)
  }
}

function handleCanvasPointerCancel(event: PointerEvent) {
  if (canvasPointer && event.pointerId === canvasPointer.pointerId) {
    canvasPointer = null
  }
}

function handleSelection(nodes: NodeObj[]) {
  const selected = nodes[0]
  if (selected) {
    tasks.select(selected.id)
    // A right-click selects the node before opening the menu; only a real
    // selection change (via click/keyboard) should dismiss it.
    if (nodeMenu.value.open && selected.id !== nodeMenu.value.mexId) {
      closeNodeMenu()
    }
  } else if (nodeMenu.value.open) {
    closeNodeMenu()
  }
}

function handleNodeContextMenu(event: MouseEvent) {
  const instance = mind.value
  const target = event.target
  if (!instance || !(target instanceof HTMLElement)) return

  const topic = target.closest<HTMLElement>('.me-tpc')
  const nodeObj = (topic as Topic | null)?.nodeObj
  if (!topic || !nodeObj) return

  event.preventDefault()
  event.stopPropagation()

  instance.selectNode(topic as Topic)
  tasks.select(String(nodeObj.id))
  nodeMenu.value = {
    open: true,
    x: event.clientX,
    y: event.clientY,
    mexId: String(nodeObj.id),
  }
}

async function toggleNodeSession() {
  const task = tasks.selectedTask
  if (!task || session.loading) return
  if (session.activeSession?.taskId === task.id) {
    await session.pause(task.id)
  } else {
    await session.start(task)
  }
  closeNodeMenu()
}

function openNodeDetail() {
  const task = tasks.selectedTask
  if (task) {
    tasks.select(task.mexId)
    ui.setDetailPanelCollapsed(false)
  }
  closeNodeMenu()
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true
  return !!target.closest('#input-box')
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return !!target.closest('button, a, [role="button"], [role="menuitem"]')
}

function hasBlockingUi(): boolean {
  if (nodeMenu.value.open || removeConfirmOpen.value || conflictOpen.value || ui.quickCaptureOpen) {
    return true
  }
  // Element Plus dialogs are teleported, so check any visible overlay as well.
  return Array.from(document.querySelectorAll<HTMLElement>('.el-overlay')).some(
    (element) => element.getClientRects().length > 0,
  )
}

function handleSpaceKeydown(event: KeyboardEvent) {
  // Mind Elixir's keypress plugin calls preventDefault on every container
  // keydown, so `defaultPrevented` cannot be used to opt out here.
  if (event.repeat) return
  if (event.code !== 'Space' && event.key !== ' ') return
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
  if (isEditableTarget(event.target) || isInteractiveTarget(event.target)) return
  if (hasBlockingUi()) return

  const task = tasks.selectedTask
  if (!task || session.loading) return

  event.preventDefault()
  if (session.activeSession?.taskId === task.id) {
    void session.pause(task.id)
  } else {
    void session.start(task)
  }
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!nodeMenu.value.open) return
  const target = event.target
  if (target instanceof Element && target.closest('[data-testid="node-context-menu"]')) {
    return
  }
  closeNodeMenu()
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && nodeMenu.value.open) {
    closeNodeMenu()
  }
  handleSpaceKeydown(event)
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
  instance.bus.removeListener('operation', closeNodeMenu)
  instance.bus.removeListener('selectNodes', handleSelection)
  instance.bus.removeListener('unselectNodes', closeNodeMenu)
  instance.bus.removeListener('move', handleCanvasMove)
  instance.bus.removeListener('changeDirection', handleDirectionChange)
  instance.bus.removeListener('scale', handleScale)
  instance.container.removeEventListener('contextmenu', handleNodeContextMenu)
  instance.container.removeEventListener('wheel', closeNodeMenu)
  instance.container.removeEventListener('pointerdown', handleEditPointerDown, true)
  instance.container.removeEventListener('pointerdown', handleCanvasPointerDown, true)
  instance.container.removeEventListener('pointermove', handleCanvasPointerMove, true)
  instance.container.removeEventListener('pointerup', handleCanvasPointerUp, true)
  instance.container.removeEventListener('pointercancel', handleCanvasPointerCancel, true)
  instance.container.removeEventListener('dblclick', handleDoubleClickEdit, true)
  instance.container.removeEventListener('keydown', handleKeydown)
  instance.container.removeEventListener('pointerup', handlePointerUp)
  canvasPointer = null
  closeNodeMenu()
  detach()
  instance.destroy()
  mind.value = null
}

async function renderTree(data: MindElixirData): Promise<boolean> {
  if (!host.value) {
    return false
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
          theme: { ...THEME, palette: ['#C7CBD1'] },
          handleWheel: handleWheelZoom,
          before: {
            removeNodes: requestRemoveConfirmation,
          },
        }),
      )
      instance.bus.addListener('operation', scheduleSync)
      instance.bus.addListener('operation', closeNodeMenu)
      instance.bus.addListener('selectNodes', handleSelection)
      instance.bus.addListener('unselectNodes', closeNodeMenu)
      instance.bus.addListener('move', handleCanvasMove)
      instance.container.addEventListener('contextmenu', handleNodeContextMenu)
      instance.container.addEventListener('wheel', closeNodeMenu, { passive: true })
      instance.container.addEventListener('keydown', handleKeydown)
      instance.container.addEventListener('pointerup', handlePointerUp)
      mind.value = instance

      const error = await instance.init(data)
      if (error) {
        throw error
      }
      if (mind.value !== instance) {
        return false
      }
      instance.bus.addListener('changeDirection', handleDirectionChange)
      instance.bus.addListener('scale', handleScale)
      instance.container.addEventListener('pointerdown', handleEditPointerDown, true)
      instance.container.addEventListener('pointerdown', handleCanvasPointerDown, true)
      instance.container.addEventListener('pointermove', handleCanvasPointerMove, true)
      instance.container.addEventListener('pointerup', handleCanvasPointerUp, true)
      instance.container.addEventListener('pointercancel', handleCanvasPointerCancel, true)
      instance.container.addEventListener('dblclick', handleDoubleClickEdit, true)
      attach(instance)
      instance.scaleFit()
      currentScale.value = instance.scaleVal
      syncStatusAttributes()
      return true
    }

    mind.value.refresh(data)
    mind.value.scaleFit()
    currentScale.value = mind.value.scaleVal
    syncStatusAttributes()
    baseline()
    return true
  } catch (error) {
    renderError.value = error instanceof Error ? error.message : '思维导图渲染失败'
    destroyMind()
    return false
  }
}

watch(
  () => tasks.tree,
  async (tree) => {
    renderError.value = ''
    const seq = ++renderSeq
    if (!tree) {
      treeRendered.value = false
      destroyMind()
      return
    }

    await nextTick()
    if (seq !== renderSeq) {
      return
    }
    const ok = await renderTree(toMindElixirData(tree))
    if (seq === renderSeq) {
      treeRendered.value = ok
    }
  },
  { immediate: true, flush: 'post' },
)

watch(
  () => props.layout,
  (layout) => applyLayout(layout),
)

watch(
  () => tasks.tree,
  async () => {
    await nextTick()
    syncStatusAttributes()
  },
  { deep: true, flush: 'post' },
)

onMounted(() => {
  window.addEventListener('beforeunload', handleBeforeUnload)
  document.addEventListener('pointerdown', handleDocumentPointerDown)
  document.addEventListener('keydown', handleDocumentKeydown)
  if (host.value) {
    resizeObserver = new ResizeObserver(scheduleResizeFit)
    resizeObserver.observe(host.value)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', handleBeforeUnload)
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
  document.removeEventListener('keydown', handleDocumentKeydown)
  resizeObserver?.disconnect()
  if (resizeFitTimer) clearTimeout(resizeFitTimer)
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

    <NodeContextMenu
      :open="nodeMenu.open"
      :x="nodeMenu.x"
      :y="nodeMenu.y"
      :active="nodeMenuActive"
      :loading="session.loading"
      @toggle-session="toggleNodeSession"
      @open-detail="openNodeDetail"
      @close="closeNodeMenu"
    />

    <div v-if="treeRendered" class="canvas-status">
      <SaveStatus @retry="retry" />
    </div>

    <div v-if="treeRendered" class="zoom-controls" aria-label="画布缩放">
      <button type="button" aria-label="缩小" data-testid="zoom-out" @click="zoomOut">−</button>
      <span data-testid="zoom-value">{{ zoomPercent }}</span>
      <button type="button" aria-label="放大" data-testid="zoom-in" @click="zoomIn">+</button>
      <button class="zoom-fit" type="button" data-testid="zoom-fit" @click="fitToWindow">适应</button>
    </div>

    <div v-if="showCanvasLoading" class="canvas-loading" role="status" data-testid="canvas-loading">
      <span class="canvas-spinner" aria-hidden="true"></span>
      <span>加载中…</span>
    </div>

    <div v-else-if="!tasks.tree" class="canvas-overlay">
      <div class="empty-icon" aria-hidden="true">
        <span></span>
        <span></span>
        <span></span>
      </div>
      <p>创建或选择一个任务空间</p>
      <small>任务树会显示在这里。</small>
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
  border-radius: 0;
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

/* Non-root nodes: one capsule shape at every depth. Root keeps Mind Elixir defaults. */
.mindmap-wrap :deep(.me-parent .me-tpc) {
  padding: 8px 18px !important;
  border: 1px solid #e5e7eb !important;
  border-radius: 999px !important;
  color: #1f2329 !important;
  background: #fff !important;
  font-size: 14px !important;
}

/* All connectors share one neutral grey, regardless of branch depth. */
.mindmap-wrap :deep(.lines path),
.mindmap-wrap :deep(.subLines path) {
  stroke: #c7cbd1;
}

/* The inline editor copies node styles; keep non-root editing box the same capsule. */
.mindmap-wrap :deep(.me-nodes:has(.me-parent .me-tpc.selected) #input-box) {
  padding: 8px 18px !important;
  border: 1px solid #e5e7eb !important;
  border-radius: 999px !important;
  color: #1f2329 !important;
  background: #fff !important;
  font-size: 14px !important;
  outline: none !important;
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

.mindmap-wrap :deep(.me-tpc[data-status='todo']) {
  --status-color: var(--status-todo, #8c8f96);
}

.mindmap-wrap :deep(.me-tpc[data-status='in_progress']) {
  --status-color: var(--status-doing, #2d7ff9);
}

.mindmap-wrap :deep(.me-tpc[data-status='completed']) {
  --status-color: var(--status-done, #22a06b);
}

.mindmap-wrap :deep(.me-tpc[data-status='on_hold']) {
  --status-color: var(--status-hold, #e0a100);
}

.mindmap-wrap :deep(.me-tpc[data-status]) {
  box-shadow:
    inset 0 0 0 2px var(--status-color),
    inset 0 0 18px color-mix(in srgb, var(--status-color) 24%, transparent),
    0 1px 2px rgba(16, 24, 40, 0.04);
  transition: box-shadow 180ms ease;
}

.canvas-status {
  position: absolute;
  top: 14px;
  right: calc(14px + var(--detail-overlay-width, 0px));
  z-index: 8;
}

.zoom-controls {
  position: absolute;
  right: calc(14px + var(--detail-overlay-width, 0px));
  bottom: 14px;
  z-index: 8;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 6px 20px rgba(16, 24, 40, 0.08);
}

.zoom-controls button {
  min-width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: #4b5563;
  background: transparent;
  font-size: 19px;
  cursor: pointer;
  transition: background 150ms ease, color 150ms ease;
}

.zoom-controls button:hover,
.zoom-controls button:focus-visible {
  color: #1d4ed8;
  background: #eff3f9;
}

.zoom-controls span {
  min-width: 48px;
  color: #6b7280;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.zoom-controls .zoom-fit {
  padding: 0 10px;
  font-size: 11px;
}

/* Keep the canvas controls in the corridor not covered by the overlays. */
.mindmap-wrap :deep(.mind-elixir-toolbar.rb) {
  right: calc(14px + var(--detail-overlay-width, 0px));
  bottom: 70px;
}

.mindmap-wrap :deep(.mind-elixir-toolbar.lt) {
  left: calc(20px + var(--sidebar-overlay-width, 0px));
}

.canvas-loading {
  position: absolute;
  inset: 0;
  z-index: 7;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: #64748b;
  background: rgba(251, 252, 254, 0.78);
  font-size: 12px;
}

.canvas-spinner {
  width: 20px;
  height: 20px;
  border: 2px solid #dbe5f4;
  border-top-color: #2d7ff9;
  border-radius: 50%;
  animation: canvas-spin 0.8s linear infinite;
}

@keyframes canvas-spin {
  to {
    transform: rotate(360deg);
  }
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

</style>

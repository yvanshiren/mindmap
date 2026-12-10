<script setup lang="ts">
import TaskDetail from '@/components/task/TaskDetail.vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()

function startResize(event: PointerEvent) {
  if (ui.detailPanelCollapsed) return
  event.preventDefault()
  const startX = event.clientX
  const startWidth = ui.detailWidth
  const move = (moveEvent: PointerEvent) => {
    ui.setDetailWidth(startWidth - (moveEvent.clientX - startX))
  }
  const stop = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop, { once: true })
}

function nudgeDetail(delta: number) {
  ui.setDetailWidth(ui.detailWidth + delta)
}
</script>

<template>
  <aside
    class="detail-panel"
    :class="{ collapsed: ui.detailPanelCollapsed }"
    :style="{ width: `${ui.detailWidth}px` }"
    :aria-hidden="ui.detailPanelCollapsed"
    :inert="ui.detailPanelCollapsed"
    aria-label="任务详情"
  >
    <header class="detail-header">
      <span>任务详情</span>
      <button
        class="close-button"
        type="button"
        aria-label="收起详情面板"
        @click="ui.setDetailPanelCollapsed(true)"
      >
        ×
      </button>
    </header>

    <div class="detail-body"><TaskDetail /></div>
    <div
      v-if="!ui.detailPanelCollapsed"
      class="resize-handle"
      role="separator"
      aria-label="调整详情宽度"
      aria-orientation="vertical"
      tabindex="0"
      data-testid="detail-resize-handle"
      @pointerdown="startResize"
      @dblclick="ui.resetDetailWidth"
      @keydown.left.prevent="nudgeDetail(8)"
      @keydown.right.prevent="nudgeDetail(-8)"
    ></div>
  </aside>
</template>

<style scoped>
/*
 * The detail panel floats above the canvas. It is a fixed overlay so opening
 * or closing it never changes the canvas host size (which would reset the
 * Mind Elixir viewport via its ResizeObserver).
 */
.detail-panel {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 36;
  min-width: 0;
  max-width: calc(100vw - 64px);
  overflow: hidden;
  border-left: 1px solid #e7ebf0;
  background: #fff;
  box-shadow: -18px 0 50px rgba(15, 23, 42, 0.16);
  transition: transform 180ms ease;
}

.resize-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -3px;
  z-index: 8;
  width: 6px;
  cursor: col-resize;
  touch-action: none;
}

.resize-handle:hover,
.resize-handle:focus-visible {
  background: #c7d6ee;
}

.detail-header {
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
  border-bottom: 1px solid #f0f3f7;
  color: #334155;
  font-size: 13px;
  font-weight: 650;
  white-space: nowrap;
}

.close-button {
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  color: #94a3b8;
  background: transparent;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.close-button:hover {
  color: #475569;
  background: #f1f5f9;
}

.detail-body {
  height: calc(100% - 64px);
  overflow: auto;
}

.collapsed {
  border-left: 0;
  pointer-events: none;
  transform: translateX(100%);
}
</style>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

import QuickCaptureDialog from '@/components/inbox/QuickCaptureDialog.vue'
import DetailPanel from '@/components/layout/DetailPanel.vue'
import Sidebar from '@/components/layout/Sidebar.vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const isNarrow = ref(false)
let narrowQuery: MediaQueryList | null = null

function applyViewport(matches: boolean) {
  isNarrow.value = matches
  if (matches) {
    if (!ui.sidebarCollapsed) ui.setSidebarCollapsed(true)
    if (!ui.detailPanelCollapsed) ui.setDetailPanelCollapsed(true)
  }
}

function handleViewportChange(event: MediaQueryListEvent) {
  applyViewport(event.matches)
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
  if (ui.quickCaptureOpen || isEditableTarget(event.target)) return
  event.preventDefault()
  ui.openQuickCapture()
}

onMounted(() => {
  narrowQuery = window.matchMedia('(max-width: 899px)')
  applyViewport(narrowQuery.matches)
  narrowQuery.addEventListener('change', handleViewportChange)
  window.addEventListener('keydown', handleGlobalKeydown)
})

onBeforeUnmount(() => {
  narrowQuery?.removeEventListener('change', handleViewportChange)
  window.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <div
    class="app-shell"
    :class="{
      'sidebar-collapsed': ui.sidebarCollapsed,
      'detail-collapsed': ui.detailPanelCollapsed,
      narrow: isNarrow,
    }"
    :style="{
      '--sidebar-content-width': `${ui.sidebarWidth}px`,
      '--detail-width': `${ui.detailWidth}px`,
    }"
  >
    <Sidebar />

    <main class="shell-content">
      <slot />
    </main>

    <DetailPanel />

    <button
      v-if="ui.detailPanelCollapsed"
      class="detail-reveal"
      type="button"
      aria-label="展开详情"
      @click="ui.setDetailPanelCollapsed(false)"
    >
      详情
    </button>

    <QuickCaptureDialog />

    <div v-if="ui.globalLoading" class="global-loading" role="status">
      <span class="loading-spinner"></span>
      加载中…
    </div>
  </div>
</template>

<style scoped>
.app-shell {
  display: grid;
  grid-template-columns:
    calc(64px + var(--sidebar-content-width)) minmax(0, 1fr)
    var(--detail-width);
  height: 100vh;
  min-height: 0;
  overflow: hidden;
  color: var(--ink, #1f2329);
  background: var(--bg, #f6f7f8);
  transition: grid-template-columns 180ms ease;
}

.app-shell.sidebar-collapsed {
  grid-template-columns: 64px minmax(0, 1fr) var(--detail-width);
}

.app-shell.detail-collapsed {
  grid-template-columns:
    calc(64px + var(--sidebar-content-width)) minmax(0, 1fr) 0;
}

.app-shell.sidebar-collapsed.detail-collapsed {
  grid-template-columns: 64px minmax(0, 1fr) 0;
}

.shell-content {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg, #f6f7f8);
}

.detail-reveal {
  position: fixed;
  top: 72px;
  right: 10px;
  z-index: 30;
  min-width: 52px;
  height: 44px;
  padding: 0 12px;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 8px;
  color: #4b5563;
  background: var(--surface, #fff);
  box-shadow: 0 4px 14px rgba(16, 24, 40, 0.08);
  font-size: 12px;
  cursor: pointer;
}

.detail-reveal:hover,
.detail-reveal:focus-visible {
  color: #1d4ed8;
  border-color: #b8cff5;
}

.global-loading {
  position: fixed;
  right: 22px;
  bottom: 22px;
  z-index: 80;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 10px 14px;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 10px;
  color: #4b5563;
  background: #fff;
  box-shadow: 0 12px 30px rgba(16, 24, 40, 0.1);
  font-size: 12px;
}

.loading-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid #d6e3f7;
  border-top-color: #2d7ff9;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 899px) {
  .app-shell,
  .app-shell.sidebar-collapsed,
  .app-shell.detail-collapsed,
  .app-shell.sidebar-collapsed.detail-collapsed {
    grid-template-columns: 64px minmax(0, 1fr) 0;
  }

  .detail-reveal {
    top: 64px;
    right: 8px;
    min-width: 44px;
    height: 44px;
  }
}
</style>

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
  if (matches && !ui.sidebarCollapsed) {
    ui.setSidebarCollapsed(true)
  }
  if (matches && !ui.detailPanelCollapsed) {
    ui.setDetailPanelCollapsed(true)
  }
}

function handleViewportChange(event: MediaQueryListEvent) {
  applyViewport(event.matches)
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
  )
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') {
    return
  }
  if (ui.quickCaptureOpen || isEditableTarget(event.target)) {
    return
  }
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
    }"
  >
    <Sidebar />

    <button
      v-if="isNarrow && !ui.sidebarCollapsed"
      class="shell-backdrop"
      aria-label="收起侧栏"
      @click="ui.setSidebarCollapsed(true)"
    ></button>

    <section class="shell-main">
      <header class="shell-topbar">
        <button
          class="icon-button"
          :aria-label="ui.sidebarCollapsed ? '展开侧栏' : '收起侧栏'"
          @click="ui.toggleSidebar()"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        <div class="topbar-title">
          <span>MindMap</span>
          <span class="topbar-divider">/</span>
          <span class="topbar-current">工作台</span>
        </div>

        <button class="detail-toggle" @click="ui.toggleDetailPanel()">
          {{ ui.detailPanelCollapsed ? '展开详情' : '收起详情' }}
        </button>
      </header>

      <main class="shell-content">
        <slot />
      </main>
    </section>

    <DetailPanel />

    <QuickCaptureDialog />

    <div v-if="ui.globalLoading" class="global-loading" role="status">
      <span class="loading-spinner"></span>
      加载中…
    </div>
  </div>
</template>

<style scoped>
.app-shell {
  --sidebar-width: 248px;
  display: grid;
  grid-template-columns: var(--sidebar-width) minmax(0, 1fr) 310px;
  height: 100vh;
  overflow: hidden;
  color: #0f172a;
  background: #f6f8fb;
  transition: grid-template-columns 180ms ease;
}

.app-shell.sidebar-collapsed {
  --sidebar-width: 72px;
}

.app-shell.detail-collapsed {
  grid-template-columns: var(--sidebar-width) minmax(0, 1fr) 0;
}

.shell-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.shell-topbar {
  height: 64px;
  flex: 0 0 64px;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 22px;
  border-bottom: 1px solid #e7ebf0;
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: blur(10px);
}

.icon-button {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid #e2e8f0;
  border-radius: 9px;
  color: #475569;
  background: #fff;
  cursor: pointer;
}

.icon-button:hover {
  color: #2563eb;
  border-color: #bfdbfe;
  background: #eff6ff;
}

.icon-button svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}

.topbar-title {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 650;
}

.topbar-divider {
  color: #cbd5e1;
  font-weight: 400;
}

.topbar-current {
  color: #64748b;
  font-weight: 500;
}

.detail-toggle {
  margin-left: auto;
  padding: 7px 11px;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  color: #475569;
  background: #fff;
  font-size: 12px;
  cursor: pointer;
}

.detail-toggle:hover {
  color: #2563eb;
  border-color: #bfdbfe;
}

.shell-content {
  min-height: 0;
  flex: 1;
  overflow: auto;
  padding: 34px clamp(22px, 4vw, 52px);
}

.shell-backdrop {
  position: fixed;
  inset: 0;
  z-index: 20;
  border: 0;
  background: rgba(15, 23, 42, 0.32);
  backdrop-filter: blur(2px);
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
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  color: #334155;
  background: #fff;
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.12);
  font-size: 13px;
}

.loading-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid #bfdbfe;
  border-top-color: #2563eb;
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
  .app-shell.detail-collapsed {
    grid-template-columns: minmax(0, 1fr);
  }

  .shell-content {
    padding: 26px 20px;
  }
}
</style>

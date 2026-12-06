<script setup lang="ts">
import TaskDetail from '@/components/task/TaskDetail.vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
</script>

<template>
  <aside
    class="detail-panel"
    :class="{ collapsed: ui.detailPanelCollapsed }"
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
  </aside>
</template>

<style scoped>
.detail-panel {
  min-width: 0;
  overflow: hidden;
  border-left: 1px solid #e7ebf0;
  background: #fff;
  transition:
    width 180ms ease,
    transform 180ms ease;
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
  width: 26px;
  height: 26px;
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
}

@media (max-width: 899px) {
  .detail-panel {
    position: fixed;
    inset: 0 0 0 auto;
    z-index: 35;
    width: min(340px, 90vw);
    transform: translateX(100%);
    box-shadow: -18px 0 50px rgba(15, 23, 42, 0.16);
  }

  .detail-panel:not(.collapsed) {
    transform: translateX(0);
  }
}
</style>

<script setup lang="ts">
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

    <div class="detail-body">
      <div class="detail-empty-icon" aria-hidden="true">
        <span></span>
        <span></span>
        <span></span>
      </div>
      <p>选择一个任务查看详情</p>
      <small>任务状态、累计耗时与工作记录将在这里显示。</small>
    </div>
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
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 28px;
  text-align: center;
}

.detail-empty-icon {
  width: 54px;
  height: 54px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  justify-content: center;
  padding: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  background: #f8fafc;
}

.detail-empty-icon span {
  height: 3px;
  border-radius: 99px;
  background: #cbd5e1;
}

.detail-empty-icon span:nth-child(2) {
  width: 72%;
}

.detail-empty-icon span:nth-child(3) {
  width: 48%;
}

.detail-body p {
  margin: 18px 0 7px;
  color: #334155;
  font-size: 14px;
  font-weight: 600;
}

.detail-body small {
  max-width: 220px;
  color: #94a3b8;
  font-size: 12px;
  line-height: 1.6;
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

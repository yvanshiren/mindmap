<script setup lang="ts">
import { computed } from 'vue'

import { useTasksStore } from '@/stores/tasks'
import type { TaskStatus } from '@/types/domain'

const tasks = useTasksStore()
const task = computed(() => tasks.selectedTask)

const statusLabels: Record<TaskStatus, string> = {
  todo: '待办',
  in_progress: '进行中',
  completed: '已完成',
  on_hold: '暂缓',
}

const statusType = computed<'info' | 'warning' | 'success' | 'danger'>(() => {
  switch (task.value?.status) {
    case 'in_progress':
      return 'warning'
    case 'completed':
      return 'success'
    case 'on_hold':
      return 'danger'
    default:
      return 'info'
  }
})
</script>

<template>
  <div v-if="!task" class="task-empty">
    <div class="empty-icon" aria-hidden="true">
      <span></span>
      <span></span>
      <span></span>
    </div>
    <p>选择一个任务查看详情</p>
    <small>任务状态、累计耗时与工作记录将在这里显示。</small>
  </div>

  <div v-else class="task-detail">
    <p class="eyebrow">TASK DETAIL</p>
    <h2 data-testid="task-detail-title">{{ task.title }}</h2>

    <div class="detail-row">
      <span class="detail-label">状态</span>
      <el-tag :type="statusType" effect="light">{{ statusLabels[task.status] }}</el-tag>
    </div>

    <div class="detail-card">
      <span class="detail-label">累计耗时</span>
      <strong>0 分钟</strong>
      <small>P4 实现</small>
    </div>

    <div class="detail-card">
      <span class="detail-label">工作记录</span>
      <p>暂无工作记录</p>
      <small>P4 实现</small>
    </div>
  </div>
</template>

<style scoped>
.task-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 28px;
  text-align: center;
}

.empty-icon {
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

.task-empty p {
  margin: 18px 0 7px;
  color: #334155;
  font-size: 14px;
  font-weight: 600;
}

.task-empty small {
  max-width: 220px;
  color: #94a3b8;
  font-size: 12px;
  line-height: 1.6;
}

.task-detail {
  padding: 24px 20px;
}

.eyebrow {
  margin: 0 0 9px;
  color: #2563eb;
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.14em;
}

.task-detail h2 {
  margin: 0 0 22px;
  color: #0f172a;
  font-size: 22px;
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: -0.025em;
  overflow-wrap: anywhere;
}

.detail-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 18px;
  border-bottom: 1px solid #edf1f5;
}

.detail-label {
  color: #64748b;
  font-size: 12px;
  font-weight: 600;
}

.detail-card {
  margin-top: 14px;
  padding: 14px;
  border: 1px solid #e8edf3;
  border-radius: 11px;
  background: #fbfcfe;
}

.detail-card strong {
  display: block;
  margin-top: 8px;
  color: #0f172a;
  font-size: 19px;
  font-weight: 720;
}

.detail-card p {
  margin: 8px 0 4px;
  color: #334155;
  font-size: 13px;
}

.detail-card small {
  color: #94a3b8;
  font-size: 10px;
}
</style>

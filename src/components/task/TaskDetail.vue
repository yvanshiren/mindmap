<script setup lang="ts">
import { computed } from 'vue'

import ActiveBadge from '@/components/work-session/ActiveBadge.vue'
import StartPauseButton from '@/components/work-session/StartPauseButton.vue'
import TaskStatusSelect from '@/components/task/TaskStatusSelect.vue'
import WorkSessionList from '@/components/task/WorkSessionList.vue'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import { formatDuration, sumSessionMs } from '@/utils/time'

const tasks = useTasksStore()
const session = useSessionStore()
const task = computed(() => tasks.selectedTask)

const taskSessions = computed(() =>
  task.value && session.sessionsTaskId === task.value.id ? session.sessions : [],
)

const totalMs = computed(() =>
  sumSessionMs(taskSessions.value, Date.now() + session.serverOffsetMs),
)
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
    <div class="title-row">
      <h2 data-testid="task-detail-title">{{ task.title }}</h2>
      <ActiveBadge :task-id="task.id" />
    </div>

    <div class="detail-row">
      <span class="detail-label">状态</span>
      <TaskStatusSelect :task="task" />
    </div>

    <StartPauseButton :task="task" />

    <div class="summary-grid">
      <div class="detail-card summary-card">
        <span class="detail-label">累计耗时</span>
        <strong data-testid="total-duration" :data-ms="totalMs">
          {{ formatDuration(totalMs) }}
        </strong>
      </div>
      <div class="detail-card summary-card">
        <span class="detail-label">记录数量</span>
        <strong>{{ taskSessions.length }} 条</strong>
      </div>
    </div>

    <WorkSessionList :task-id="task.id" />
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
  padding: 24px 20px 32px;
}

.eyebrow {
  margin: 0 0 9px;
  color: #2563eb;
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.14em;
}

.title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 20px;
}

.title-row h2 {
  min-width: 0;
  margin: 0;
  color: #0f172a;
  font-size: 21px;
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: -0.025em;
  overflow-wrap: anywhere;
}

.detail-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 16px;
  border-bottom: 1px solid #edf1f5;
}

.detail-label {
  color: #64748b;
  font-size: 12px;
  font-weight: 600;
}

.summary-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
  margin-top: 14px;
}

.detail-card {
  padding: 13px;
  border: 1px solid #e8edf3;
  border-radius: 11px;
  background: #fbfcfe;
}

.summary-card strong {
  display: block;
  margin-top: 7px;
  color: #0f172a;
  font-size: 16px;
  font-weight: 720;
}
</style>

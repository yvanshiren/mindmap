<script setup lang="ts">
import { computed } from 'vue'

import ActiveBadge from '@/components/work-session/ActiveBadge.vue'
import StartPauseButton from '@/components/work-session/StartPauseButton.vue'
import TaskStatusSelect from '@/components/task/TaskStatusSelect.vue'
import WorkSessionList from '@/components/task/WorkSessionList.vue'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import type { TaskStatus } from '@/types/domain'
import { formatDuration } from '@/utils/time'

const tasks = useTasksStore()
const session = useSessionStore()
const task = computed(() => tasks.selectedTask)

const ownSessions = computed(() =>
  task.value && session.sessionsTaskId === task.value.id ? session.ownSessions : [],
)

const durationState = computed<'loading' | 'ready' | 'error'>(() => {
  const current = task.value
  if (!current || session.sessionsTaskId !== current.id) {
    return 'loading'
  }
  if (session.sessionsLoaded) {
    return 'ready'
  }
  return session.sessionsError ? 'error' : 'loading'
})

const durationsReady = computed(() => durationState.value === 'ready')

const selfMs = computed(() =>
  task.value && session.sessionsTaskId === task.value.id ? session.selfMs : 0,
)

const subtreeMs = computed(() =>
  task.value && session.sessionsTaskId === task.value.id ? session.subtreeMs : 0,
)

const isContainer = computed(() => (task.value ? tasks.hasChildren(task.value.id) : false))
const progress = computed(() =>
  task.value ? tasks.childProgress(task.value.id) : { completed: 0, total: 0 },
)

const statusLabels: Record<TaskStatus, string> = {
  todo: '待办',
  in_progress: '进行中',
  completed: '已完成',
  on_hold: '已暂缓',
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
    <div class="title-row">
      <h2 data-testid="task-detail-title" :title="task.title">{{ task.title }}</h2>
      <ActiveBadge :task-id="task.id" />
    </div>

    <div class="detail-row">
      <span class="detail-label">状态</span>
      <div v-if="isContainer" class="container-status">
        <el-tag :type="statusType" effect="light" data-testid="container-status">
          {{ statusLabels[task.status] }}
        </el-tag>
        <span class="rollup-note">由子任务自动决定</span>
        <span class="child-progress" data-testid="child-progress">
          {{ progress.completed }}/{{ progress.total }}
        </span>
      </div>
      <TaskStatusSelect v-else :task="task" />
    </div>

    <StartPauseButton :task="task" />

    <div class="summary-grid">
      <div class="detail-card summary-card">
        <span class="detail-label">自身耗时</span>
        <strong
          data-testid="self-duration"
          :data-ms="durationsReady ? selfMs : undefined"
          :data-loading="durationState === 'loading' ? 'true' : undefined"
          :aria-busy="durationState === 'loading'"
          :title="durationState === 'error' ? (session.sessionsError ?? undefined) : undefined"
        >
          <span
            v-if="durationState === 'loading'"
            class="duration-spinner"
            role="status"
            aria-label="加载中"
            data-testid="self-duration-loading"
          ></span>
          <template v-else-if="durationState === 'error'">—</template>
          <template v-else>{{ formatDuration(selfMs) }}</template>
        </strong>
      </div>
      <div class="detail-card summary-card">
        <span class="detail-label">含子任务耗时</span>
        <strong
          data-testid="subtree-duration"
          :data-ms="durationsReady ? subtreeMs : undefined"
          :data-loading="durationState === 'loading' ? 'true' : undefined"
          :aria-busy="durationState === 'loading'"
          :title="durationState === 'error' ? (session.sessionsError ?? undefined) : undefined"
        >
          <span
            v-if="durationState === 'loading'"
            class="duration-spinner"
            role="status"
            aria-label="加载中"
            data-testid="subtree-duration-loading"
          ></span>
          <template v-else-if="durationState === 'error'">—</template>
          <template v-else>{{ formatDuration(subtreeMs) }}</template>
        </strong>
      </div>
    </div>

    <p class="record-summary">当前任务记录 {{ ownSessions.length }} 条</p>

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
  height: 44px;
  display: -webkit-box;
  overflow: hidden;
  font-size: 14px;
  font-weight: 700;
  line-height: 22px;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.detail-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 16px;
  border-bottom: 1px solid #edf1f5;
}

.container-status {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
}

.rollup-note {
  color: #94a3b8;
  font-size: 9px;
}

.child-progress {
  padding: 3px 6px;
  border-radius: 999px;
  color: #475569;
  background: #f1f5f9;
  font-size: 9px;
  font-weight: 700;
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

.duration-spinner {
  display: inline-block;
  width: 14px;
  height: 14px;
  margin: 2px 0;
  border: 2px solid #dbe5f4;
  border-top-color: #2d7ff9;
  border-radius: 50%;
  vertical-align: middle;
  animation: duration-spin 0.8s linear infinite;
}

@keyframes duration-spin {
  to {
    transform: rotate(360deg);
  }
}

.record-summary {
  margin: 10px 2px 0;
  color: #94a3b8;
  font-size: 10px;
  text-align: right;
}
</style>

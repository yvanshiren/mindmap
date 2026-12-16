<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import type { WorkSession } from '@/types/domain'
import { formatDuration, sumSessionMs } from '@/utils/time'

const props = defineProps<{ taskId: string }>()
const session = useSessionStore()
const tasks = useTasksStore()
const editingId = ref<string | null>(null)
const noteDraft = ref('')

const rows = computed(() =>
  session.sessionsTaskId === props.taskId ? session.ownSessions : [],
)
const sessionsPending = computed(() => {
  if (session.sessionsTaskId !== props.taskId) {
    return true
  }
  if (session.sessionsLoaded) {
    return false
  }
  return !session.sessionsError
})
const sessionsFailed = computed(
  () =>
    session.sessionsTaskId === props.taskId &&
    !session.sessionsLoaded &&
    !session.sessionsLoading &&
    !!session.sessionsError,
)
const nowMs = computed(() => Date.now() + session.serverOffsetMs)

watch(
  () => props.taskId,
  (taskId) => {
    editingId.value = null
    noteDraft.value = ''
    void session.loadSessions(taskId, tasks.descendantIds(taskId))
  },
  { immediate: true },
)

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value))
}

function rowDuration(row: WorkSession): string {
  return formatDuration(sumSessionMs([row], nowMs.value))
}

function beginEdit(row: WorkSession) {
  editingId.value = row.id
  noteDraft.value = row.note ?? ''
}

async function saveNote(row: WorkSession) {
  await session.updateNote(row.id, noteDraft.value)
  editingId.value = null
}
</script>

<template>
  <section class="session-list">
    <div class="section-heading">
      <span>工作记录</span>
      <span>{{ rows.length }} 条</span>
    </div>

    <p v-if="sessionsPending" class="session-empty">加载中…</p>
    <p v-else-if="sessionsFailed" class="session-empty">加载失败</p>
    <p v-else-if="rows.length === 0" class="session-empty">暂无工作记录</p>

    <article
      v-for="row in rows"
      :key="row.id"
      class="session-row"
      data-testid="session-row"
    >
      <div class="session-topline">
        <span class="session-time">
          {{ formatDateTime(row.startedAt) }} —
          {{ row.endedAt ? formatDateTime(row.endedAt) : '记录中' }}
        </span>
        <span class="session-duration">{{ rowDuration(row) }}</span>
      </div>

      <div v-if="editingId === row.id" class="note-editor">
        <el-input
          v-model="noteDraft"
          maxlength="2000"
          type="textarea"
          :autosize="{ minRows: 2, maxRows: 4 }"
          placeholder="记录这次工作的备注"
        />
        <div class="note-actions">
          <el-button size="small" @click="editingId = null">取消</el-button>
          <el-button size="small" type="primary" @click="saveNote(row)">保存备注</el-button>
        </div>
      </div>

      <div v-else class="session-note-row">
        <p class="session-note">{{ row.note || '暂无备注' }}</p>
        <div class="row-actions">
          <el-button link type="primary" @click="beginEdit(row)">编辑备注</el-button>
          <el-popconfirm
            v-if="row.endedAt"
            title="确定删除这条工作记录？"
            confirm-button-text="删除"
            cancel-button-text="取消"
            @confirm="session.removeSession(row.id)"
          >
            <template #reference>
              <el-button link type="danger">删除</el-button>
            </template>
          </el-popconfirm>
        </div>
      </div>
    </article>
  </section>
</template>

<style scoped>
.session-list {
  margin-top: 18px;
}

.section-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 9px;
  color: #64748b;
  font-size: 11px;
  font-weight: 650;
}

.session-empty {
  margin: 0;
  padding: 14px;
  border: 1px dashed #e2e8f0;
  border-radius: 10px;
  color: #94a3b8;
  background: #fbfcfe;
  font-size: 12px;
  text-align: center;
}

.session-row {
  margin-bottom: 8px;
  padding: 11px;
  border: 1px solid #e8edf3;
  border-radius: 10px;
  background: #fbfcfe;
}

.session-topline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.session-time {
  color: #64748b;
  font-size: 10px;
}

.session-duration {
  color: #1d4ed8;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.session-note-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
}

.session-note {
  min-width: 0;
  margin: 0;
  color: #475569;
  font-size: 11px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.row-actions {
  flex: 0 0 auto;
  display: flex;
}

.note-editor {
  margin-top: 9px;
}

.note-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 7px;
}
</style>

import { ElMessage } from 'element-plus'
import { defineStore } from 'pinia'

import {
  deleteWorkSession,
  getActiveSession,
  listSessionsForTaskIds,
  pauseActiveSession,
  setTaskStatus,
  startWorkSession,
  updateSessionNote,
} from '@/services/workSessions'
import { useMapsStore } from '@/stores/maps'
import { useTasksStore } from '@/stores/tasks'
import type { TaskNode, TaskStatus, WorkSession } from '@/types/domain'
import { sumSessionMs } from '@/utils/time'

let listening = false
let channel: BroadcastChannel | null = null
let refreshTimer: ReturnType<typeof setTimeout> | null = null
let sessionsRequestSeq = 0

function broadcastSessionChanged() {
  channel?.postMessage({ type: 'session-changed' })
}

function serverOffset(serverNow: string): number {
  const parsed = Date.parse(serverNow)
  return Number.isFinite(parsed) ? parsed - Date.now() : 0
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请稍后重试'
}

export interface PauseSessionResult {
  ok: boolean
  error?: string
}

export const useSessionStore = defineStore('session', {
  state: () => ({
    activeSession: null as WorkSession | null,
    activeTask: null as TaskNode | null,
    loading: false,
    serverOffsetMs: 0,
    sessions: [] as WorkSession[],
    sessionsTaskId: null as string | null,
    sessionsLoading: false,
    sessionsLoaded: false,
    sessionsError: null as string | null,
  }),

  getters: {
    ownSessions(state): WorkSession[] {
      return state.sessions.filter((session) => session.taskId === state.sessionsTaskId)
    },

    selfMs(state): number {
      const own = state.sessions.filter((session) => session.taskId === state.sessionsTaskId)
      return sumSessionMs(own, Date.now() + state.serverOffsetMs)
    },

    subtreeMs(state): number {
      return sumSessionMs(state.sessions, Date.now() + state.serverOffsetMs)
    },
  },

  actions: {
    init() {
      if (listening || typeof window === 'undefined') {
        return
      }
      listening = true

      window.addEventListener('focus', () => this.scheduleRefresh())
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.scheduleRefresh()
        }
      })

      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel('mindmap')
        channel.addEventListener('message', (event) => {
          if (event.data?.type === 'session-changed') {
            this.scheduleRefresh()
          }
        })
      }
    },

    scheduleRefresh() {
      if (refreshTimer) {
        clearTimeout(refreshTimer)
      }
      refreshTimer = setTimeout(() => {
        refreshTimer = null
        void this.refreshActive().finally(() => {
          const tasks = useTasksStore()
          const task = tasks.selectedTask
          if (task) {
            void this.loadSessions(task.id, tasks.descendantIds(task.id))
          }
        })
      }, 500)
    },

    async refreshActive() {
      try {
        const active = await getActiveSession()
        this.activeSession = active
        const tasks = useTasksStore()
        this.activeTask = active ? tasks.taskById(active.taskId) : null
        if (active) {
          tasks.updateTask(active.taskId, { status: 'in_progress', completedAt: null })
        }
      } catch {
        // Focus refresh is best-effort; user-triggered mutations surface errors below.
      }
    },

    async start(task: TaskNode) {
      if (this.loading || this.activeSession?.taskId === task.id) {
        return
      }

      this.loading = true
      try {
        const result = await startWorkSession(task.id)
        this.serverOffsetMs = serverOffset(result.serverNow)
        this.activeSession = result.session

        const tasks = useTasksStore()
        tasks.applyAffectedTasks(result.affectedTasks)
        useMapsStore().applyRootStatus(result.affectedTasks)
        tasks.updateTask(task.id, { status: 'in_progress', completedAt: null })
        this.activeTask = tasks.taskById(task.id) ?? task
        if (tasks.selectedTask?.id === task.id) {
          void this.loadSessions(task.id, tasks.descendantIds(task.id))
        }
        broadcastSessionChanged()
      } catch (error) {
        ElMessage.error(errorMessage(error))
      } finally {
        this.loading = false
      }
    },

    async pause(expectedTaskId?: string): Promise<PauseSessionResult> {
      if (this.loading) {
        return { ok: false, error: '正在处理中，请稍后重试' }
      }

      const previousSession = this.activeSession
      const previousTask = this.activeTask
      const targetTaskId = expectedTaskId ?? previousSession?.taskId
      this.loading = true
      this.activeSession = null
      this.activeTask = null

      try {
        const result = await pauseActiveSession(expectedTaskId)
        this.serverOffsetMs = serverOffset(result.serverNow)
        const tasks = useTasksStore()
        tasks.applyAffectedTasks(result.affectedTasks)
        useMapsStore().applyRootStatus(result.affectedTasks)
        if (targetTaskId && tasks.selectedTask?.id === targetTaskId) {
          void this.loadSessions(targetTaskId, tasks.descendantIds(targetTaskId))
        }
        broadcastSessionChanged()
        return { ok: true }
      } catch (error) {
        this.activeSession = previousSession
        this.activeTask = previousTask
        const message = errorMessage(error)
        ElMessage.error(message)
        return { ok: false, error: message }
      } finally {
        this.loading = false
      }
    },

    async setStatus(taskId: string, status: TaskStatus) {
      if (this.loading) {
        return
      }

      const tasks = useTasksStore()
      const previousTask = tasks.taskById(taskId)
      const previousStatus = previousTask?.status
      const previousCompletedAt = previousTask?.completedAt
      this.loading = true
      tasks.updateTask(taskId, {
        status,
        completedAt: status === 'completed' ? new Date().toISOString() : null,
      })

      try {
        const result = await setTaskStatus(taskId, status)
        this.serverOffsetMs = serverOffset(result.serverNow)
        tasks.applyAffectedTasks(result.affectedTasks)
        useMapsStore().applyRootStatus(result.affectedTasks)
        tasks.updateTask(taskId, { status: result.status, completedAt: result.completedAt })
        this.activeSession = result.activeSession
        this.activeTask = result.activeSession
          ? tasks.taskById(result.activeSession.taskId)
          : null
        if (tasks.selectedTask?.id === taskId) {
          void this.loadSessions(taskId, tasks.descendantIds(taskId))
        }
        broadcastSessionChanged()
      } catch (error) {
        if (previousStatus) {
          tasks.updateTask(taskId, {
            status: previousStatus,
            completedAt: previousCompletedAt ?? null,
          })
        }
        ElMessage.error(errorMessage(error))
      } finally {
        this.loading = false
      }
    },

    async loadSessions(taskId: string, taskIds: string[]) {
      const requestSeq = ++sessionsRequestSeq
      const sameTask = this.sessionsTaskId === taskId
      if (!sameTask) {
        this.sessions = []
        this.sessionsLoaded = false
      }
      this.sessionsTaskId = taskId
      this.sessionsLoading = true
      this.sessionsError = null

      try {
        const sessions = await listSessionsForTaskIds(taskIds.length > 0 ? taskIds : [taskId])
        if (requestSeq !== sessionsRequestSeq || this.sessionsTaskId !== taskId) {
          return
        }
        this.sessions = sessions
        this.sessionsLoaded = true
        this.sessionsError = null
      } catch (error) {
        if (requestSeq === sessionsRequestSeq && this.sessionsTaskId === taskId) {
          this.sessionsError = errorMessage(error)
          ElMessage.error(this.sessionsError)
        }
      } finally {
        if (requestSeq === sessionsRequestSeq && this.sessionsTaskId === taskId) {
          this.sessionsLoading = false
        }
      }
    },

    async updateNote(sessionId: string, note: string) {
      try {
        await updateSessionNote(sessionId, note)
        const session = this.sessions.find((item) => item.id === sessionId)
        if (session) {
          session.note = note.trim() || null
        }
      } catch (error) {
        ElMessage.error(errorMessage(error))
      }
    },

    async removeSession(sessionId: string) {
      try {
        await deleteWorkSession(sessionId)
        this.sessions = this.sessions.filter((session) => session.id !== sessionId)
      } catch (error) {
        ElMessage.error(errorMessage(error))
      }
    },

    clearActive() {
      if (!this.activeSession) {
        return
      }
      this.activeSession = null
      this.activeTask = null
      broadcastSessionChanged()
    },

    reset() {
      sessionsRequestSeq += 1
      this.activeSession = null
      this.activeTask = null
      this.loading = false
      this.serverOffsetMs = 0
      this.sessions = []
      this.sessionsTaskId = null
      this.sessionsLoading = false
      this.sessionsLoaded = false
      this.sessionsError = null
    },
  },
})

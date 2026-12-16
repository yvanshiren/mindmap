import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const elementMocks = vi.hoisted(() => ({
  error: vi.fn(),
}))

const serviceMocks = vi.hoisted(() => ({
  listSessionsForTaskIds: vi.fn(),
}))

vi.mock('element-plus', () => ({
  ElMessage: { error: elementMocks.error },
}))

vi.mock('@/services/workSessions', () => ({
  deleteWorkSession: vi.fn(),
  getActiveSession: vi.fn(),
  listSessionsForTaskIds: serviceMocks.listSessionsForTaskIds,
  pauseActiveSession: vi.fn(),
  setTaskStatus: vi.fn(),
  startWorkSession: vi.fn(),
  updateSessionNote: vi.fn(),
}))

import { useSessionStore } from '@/stores/session'
import type { WorkSession } from '@/types/domain'

function session(id: string, taskId: string): WorkSession {
  return {
    id,
    taskId,
    startedAt: '2026-12-06T01:00:00.000Z',
    endedAt: '2026-12-06T01:01:00.000Z',
    note: null,
    createdAt: '2026-12-06T01:00:00.000Z',
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('session history loading', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    serviceMocks.listSessionsForTaskIds.mockReset()
    elementMocks.error.mockReset()
  })

  it('clears old rows and ignores a stale response after switching tasks', async () => {
    const store = useSessionStore()
    store.sessions = [session('old', 'old-task')]

    const first = deferred<WorkSession[]>()
    const second = deferred<WorkSession[]>()
    serviceMocks.listSessionsForTaskIds
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)

    const firstLoad = store.loadSessions('task-a', ['task-a'])
    expect(store.sessions).toEqual([])
    const secondLoad = store.loadSessions('task-b', ['task-b'])

    second.resolve([session('b', 'task-b')])
    await secondLoad
    expect(store.sessionsTaskId).toBe('task-b')
    expect(store.sessions.map((item) => item.id)).toEqual(['b'])

    first.resolve([session('a', 'task-a')])
    await firstLoad
    expect(store.sessionsTaskId).toBe('task-b')
    expect(store.sessions.map((item) => item.id)).toEqual(['b'])
    expect(store.sessionsLoading).toBe(false)
  })

  it('calculates own and subtree time including an active descendant session', () => {
    const store = useSessionStore()
    const own = session('own', 'root-task')
    own.startedAt = '2026-12-06T01:00:00.000Z'
    own.endedAt = '2026-12-06T01:10:00.000Z'
    const active = session('active', 'child-task')
    active.startedAt = new Date(Date.now() - 60_000).toISOString()
    active.endedAt = null

    store.$patch({
      sessions: [own, active],
      sessionsTaskId: 'root-task',
      serverOffsetMs: 0,
    })

    expect(store.ownSessions.map((item) => item.id)).toEqual(['own'])
    expect(store.selfMs).toBe(10 * 60_000)
    expect(store.subtreeMs).toBeGreaterThanOrEqual(11 * 60_000)
    expect(store.subtreeMs).toBeLessThan(11 * 60_000 + 5_000)
  })

  it('tracks load completion and keeps existing rows during a same-task refresh', async () => {
    const store = useSessionStore()
    const first = deferred<WorkSession[]>()
    serviceMocks.listSessionsForTaskIds.mockReturnValueOnce(first.promise)

    const initialLoad = store.loadSessions('task-a', ['task-a'])
    expect(store.sessionsTaskId).toBe('task-a')
    expect(store.sessionsLoading).toBe(true)
    expect(store.sessionsLoaded).toBe(false)

    first.resolve([session('a', 'task-a')])
    await initialLoad
    expect(store.sessionsLoading).toBe(false)
    expect(store.sessionsLoaded).toBe(true)
    expect(store.sessionsError).toBeNull()

    const refresh = deferred<WorkSession[]>()
    serviceMocks.listSessionsForTaskIds.mockReturnValueOnce(refresh.promise)
    const refreshing = store.loadSessions('task-a', ['task-a'])
    expect(store.sessionsLoading).toBe(true)
    expect(store.sessionsLoaded).toBe(true)
    expect(store.sessions.map((item) => item.id)).toEqual(['a'])

    refresh.resolve([])
    await refreshing
    expect(store.sessions).toEqual([])
    expect(store.sessionsLoaded).toBe(true)
    expect(store.sessionsLoading).toBe(false)
  })

  it('clears the previous task data and marks the new task unready when switching', async () => {
    const store = useSessionStore()
    store.$patch({
      sessions: [session('a', 'task-a')],
      sessionsTaskId: 'task-a',
      sessionsLoaded: true,
      sessionsLoading: false,
      sessionsError: 'stale error',
    })

    const next = deferred<WorkSession[]>()
    serviceMocks.listSessionsForTaskIds.mockReturnValueOnce(next.promise)
    const loading = store.loadSessions('task-b', ['task-b'])

    expect(store.sessionsTaskId).toBe('task-b')
    expect(store.sessions).toEqual([])
    expect(store.sessionsLoaded).toBe(false)
    expect(store.sessionsLoading).toBe(true)
    expect(store.sessionsError).toBeNull()

    next.resolve([session('b', 'task-b')])
    await loading
    expect(store.sessions.map((item) => item.id)).toEqual(['b'])
    expect(store.sessionsLoaded).toBe(true)
    expect(store.sessionsLoading).toBe(false)
  })

  it('records an initial load error without presenting it as loaded, then recovers on retry', async () => {
    const store = useSessionStore()
    serviceMocks.listSessionsForTaskIds.mockRejectedValueOnce(new Error('网络连接失败'))

    await store.loadSessions('task-a', ['task-a'])
    expect(store.sessionsTaskId).toBe('task-a')
    expect(store.sessionsLoading).toBe(false)
    expect(store.sessionsLoaded).toBe(false)
    expect(store.sessionsError).toBe('网络连接失败')
    expect(elementMocks.error).toHaveBeenCalledWith('网络连接失败')

    serviceMocks.listSessionsForTaskIds.mockResolvedValueOnce([])
    await store.loadSessions('task-a', ['task-a'])
    expect(store.sessionsLoaded).toBe(true)
    expect(store.sessionsLoading).toBe(false)
    expect(store.sessionsError).toBeNull()
  })

  it('keeps loaded values when a same-task refresh fails', async () => {
    const store = useSessionStore()
    serviceMocks.listSessionsForTaskIds.mockResolvedValueOnce([session('a', 'task-a')])
    await store.loadSessions('task-a', ['task-a'])

    serviceMocks.listSessionsForTaskIds.mockRejectedValueOnce(new Error('网络连接失败'))
    await store.loadSessions('task-a', ['task-a'])

    expect(store.sessionsLoaded).toBe(true)
    expect(store.sessions.map((item) => item.id)).toEqual(['a'])
    expect(store.sessionsLoading).toBe(false)
    expect(store.sessionsError).toBe('网络连接失败')
  })
})

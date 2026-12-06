import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const serviceMocks = vi.hoisted(() => ({
  listTaskSessions: vi.fn(),
}))

vi.mock('@/services/workSessions', () => ({
  deleteWorkSession: vi.fn(),
  getActiveSession: vi.fn(),
  listTaskSessions: serviceMocks.listTaskSessions,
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
    serviceMocks.listTaskSessions.mockReset()
  })

  it('clears old rows and ignores a stale response after switching tasks', async () => {
    const store = useSessionStore()
    store.sessions = [session('old', 'old-task')]

    const first = deferred<WorkSession[]>()
    const second = deferred<WorkSession[]>()
    serviceMocks.listTaskSessions
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)

    const firstLoad = store.loadSessions('task-a')
    expect(store.sessions).toEqual([])
    const secondLoad = store.loadSessions('task-b')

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
})

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const serviceMocks = vi.hoisted(() => ({
  loadTasks: vi.fn(),
}))

vi.mock('@/services/tasks', () => ({
  loadTasks: serviceMocks.loadTasks,
  loadTasksByMexIds: vi.fn().mockResolvedValue([]),
  syncMapStructure: vi.fn(),
}))

import { useTasksStore } from '@/stores/tasks'
import type { Task } from '@/types/domain'

function rootTask(mapId: string, title: string): Task {
  return {
    id: `root-${mapId}`,
    mapId,
    mexId: `mex-${mapId}`,
    parentId: null,
    title,
    status: 'todo',
    sortOrder: 0,
    completedAt: null,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('task map cache', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    serviceMocks.loadTasks.mockReset()
  })

  it('renders cached tasks immediately and then refreshes in the background', async () => {
    const store = useTasksStore()
    serviceMocks.loadTasks
      .mockResolvedValueOnce([rootTask('a', 'A old')])
      .mockResolvedValueOnce([rootTask('b', 'B')])
    await store.load('a', 0)
    await store.load('b', 0)

    const refresh = deferred<Task[]>()
    serviceMocks.loadTasks.mockReturnValueOnce(refresh.promise)
    const loadingA = store.load('a', 1)

    expect(store.currentMapId).toBe('a')
    expect(store.tree?.title).toBe('A old')
    expect(store.loading).toBe(true)

    refresh.resolve([rootTask('a', 'A new')])
    await loadingA
    expect(store.tree?.title).toBe('A new')
    expect(store.cache.a?.revision).toBe(1)
    expect(store.loading).toBe(false)
  })
})

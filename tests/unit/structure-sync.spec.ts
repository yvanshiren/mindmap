import type MindElixir from 'mind-elixir'
import type { MindElixirData } from 'mind-elixir'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const syncMock = vi.hoisted(() => vi.fn())

vi.mock('@/services/tasks', () => ({
  loadTasks: vi.fn(),
  loadTasksByMexIds: vi.fn().mockResolvedValue([]),
  syncMapStructure: syncMock,
}))

import { useStructureSync } from '@/composables/useStructureSync'
import { useTasksStore } from '@/stores/tasks'

function snapshot(topic: string): MindElixirData {
  return {
    nodeData: {
      id: 'root-mex',
      topic,
    },
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const delay = (milliseconds: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds)
  })

describe('structure sync race handling', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    syncMock.mockReset()
  })

  it('re-evaluates the current canvas snapshot after an in-flight save', async () => {
    const tasks = useTasksStore()
    tasks.$patch({
      currentMapId: 'map-1',
      revision: 0,
      saveStatus: 'idle',
    })

    let current = snapshot('B')
    const fakeMind = {
      getData: () => current,
    } as unknown as MindElixir
    const firstSync = deferred<{
      revision: number
      activeSession: null
      affectedTasks: []
    }>()
    syncMock
      .mockReturnValueOnce(firstSync.promise)
      .mockResolvedValueOnce({ revision: 2, activeSession: null, affectedTasks: [] })

    const sync = useStructureSync()
    sync.attach(fakeMind)

    current = snapshot('A')
    sync.scheduleSync()
    expect(tasks.saveStatus).toBe('saving')

    await delay(650)
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(syncMock.mock.calls[0]?.[2]?.[0]?.title).toBe('A')

    current = snapshot('B')
    sync.scheduleSync()
    expect(tasks.saveStatus).toBe('saving')
    expect(syncMock).toHaveBeenCalledTimes(1)

    firstSync.resolve({ revision: 1, activeSession: null, affectedTasks: [] })

    await vi.waitFor(() => {
      expect(syncMock).toHaveBeenCalledTimes(2)
    })
    expect(syncMock.mock.calls[1]?.[1]).toBe(1)
    expect(syncMock.mock.calls[1]?.[2]?.[0]?.title).toBe('B')

    await vi.waitFor(() => {
      expect(tasks.saveStatus).toBe('saved')
      expect(tasks.revision).toBe(2)
    })
    expect(sync.hasUnsavedChanges()).toBe(false)

    sync.detach()
  })
})

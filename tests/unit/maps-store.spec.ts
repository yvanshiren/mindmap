import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const serviceMocks = vi.hoisted(() => ({
  createMap: vi.fn(),
  listMaps: vi.fn(),
}))

vi.mock('@/services/maps', () => ({
  createMap: serviceMocks.createMap,
  deleteMap: vi.fn(),
  listMaps: serviceMocks.listMaps,
  renameMap: vi.fn(),
  updateLayout: vi.fn(),
}))

import { useMapsStore } from '@/stores/maps'
import type { TaskMap } from '@/types/domain'

function map(
  id: string,
  status: TaskMap['rootStatus'],
  completedAt: string | null,
  updatedAt = '2026-12-06T00:00:00.000Z',
): TaskMap {
  return {
    id,
    title: id,
    revision: 0,
    layout: 'right',
    rootTaskId: `root-${id}`,
    rootStatus: status,
    rootCompletedAt: completedAt,
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('maps store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    serviceMocks.createMap.mockReset()
    serviceMocks.listMaps.mockReset()
  })

  it('groups active/completed maps and applies root status changes in place', () => {
    const active = map('active', 'in_progress', null)
    const oldCompleted = map('old', 'completed', '2026-12-06T01:00:00.000Z')
    const newCompleted = map('new', 'completed', '2026-12-06T02:00:00.000Z')
    const store = useMapsStore()
    store.$patch({ list: [active, oldCompleted, newCompleted] })

    expect(store.activeMaps.map((item) => item.id)).toEqual(['active'])
    expect(store.completedMaps.map((item) => item.id)).toEqual(['new', 'old'])

    store.applyRootStatus([
      { id: 'root-active', status: 'completed', completedAt: '2026-12-06T03:00:00.000Z' },
    ])
    expect(store.activeMaps).toHaveLength(0)
    expect(store.completedMaps[0]?.id).toBe('active')

    store.applyRootStatus([
      { id: 'root-active', status: 'in_progress', completedAt: null },
    ])
    expect(store.activeMaps.map((item) => item.id)).toEqual(['active'])
    expect(store.completedMaps).toHaveLength(2)
  })

  it('does not send a second create request while one is pending', async () => {
    const pending = deferred<TaskMap>()
    serviceMocks.createMap.mockReturnValueOnce(pending.promise)
    const store = useMapsStore()

    const first = store.create('First')
    expect(store.creating).toBe(true)
    await expect(store.create('Second')).resolves.toBeNull()
    expect(serviceMocks.createMap).toHaveBeenCalledTimes(1)

    const created = map('created', 'todo', null)
    pending.resolve(created)
    await expect(first).resolves.toBe(created)
    expect(store.creating).toBe(false)
    expect(store.currentId).toBe('created')
  })

  it('ignores a stale map-list load that resolves after create', async () => {
    const staleLoad = deferred<TaskMap[]>()
    serviceMocks.listMaps.mockReturnValueOnce(staleLoad.promise)
    const created = map('created', 'todo', null)
    serviceMocks.createMap.mockResolvedValueOnce(created)
    const store = useMapsStore()

    const loading = store.load()
    await store.create('New map')
    staleLoad.resolve([])
    await loading

    expect(store.list.map((item) => item.id)).toEqual(['created'])
    expect(store.currentId).toBe('created')
  })
})

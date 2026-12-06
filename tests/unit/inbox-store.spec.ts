import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const serviceMocks = vi.hoisted(() => ({
  captureInboxItem: vi.fn(),
  updateInboxContent: vi.fn(),
  deleteInboxItem: vi.fn(),
  convertInboxItems: vi.fn(),
  listInboxItems: vi.fn(),
}))

vi.mock('@/services/inbox', () => ({
  captureInboxItem: serviceMocks.captureInboxItem,
  convertInboxItems: serviceMocks.convertInboxItems,
  deleteInboxItem: serviceMocks.deleteInboxItem,
  listInboxItems: serviceMocks.listInboxItems,
  updateInboxContent: serviceMocks.updateInboxContent,
}))

import { useInboxStore } from '@/stores/inbox'
import type { InboxItem, Task } from '@/types/domain'

function item(id: string, status: InboxItem['status'], content = id): InboxItem {
  return {
    id,
    content,
    status,
    targetTaskId: null,
    createdAt: '2026-12-06T01:00:00.000Z',
    updatedAt: '2026-12-06T01:00:00.000Z',
  }
}

function task(id: string): Task {
  return {
    id,
    mapId: 'map-1',
    mexId: `mex-${id}`,
    parentId: 'root',
    title: id,
    status: 'todo',
    sortOrder: 0,
    completedAt: null,
  }
}

describe('inbox store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    Object.values(serviceMocks).forEach((mock) => mock.mockReset())
  })

  it('groups pending and converted items', () => {
    const store = useInboxStore()
    store.$patch({ items: [item('pending', 'pending'), item('done', 'converted')] })

    expect(store.pendingItems.map((entry) => entry.id)).toEqual(['pending'])
    expect(store.convertedItems.map((entry) => entry.id)).toEqual(['done'])
  })

  it('captures, updates, and removes items in local state', async () => {
    const store = useInboxStore()
    const captured = item('captured', 'pending', 'captured content')
    serviceMocks.captureInboxItem.mockResolvedValue(captured)
    await store.capture('captured content')
    expect(store.items[0]).toEqual(captured)

    const updated = { ...captured, content: 'updated content' }
    serviceMocks.updateInboxContent.mockResolvedValue(updated)
    await store.update('captured', 'updated content')
    expect(store.items[0]?.content).toBe('updated content')

    serviceMocks.deleteInboxItem.mockResolvedValue(undefined)
    await store.remove('captured')
    expect(store.items).toHaveLength(0)
  })

  it('marks converted items with their target task ids', async () => {
    const store = useInboxStore()
    store.$patch({ items: [item('one', 'pending'), item('two', 'pending')] })
    serviceMocks.convertInboxItems.mockResolvedValue({
      tasks: [task('task-1'), task('task-2')],
      revision: 2,
      affectedTasks: [],
    })

    const result = await store.convert(['one', 'two'], 'map-1', 'root')

    expect(result.tasks).toHaveLength(2)
    expect(store.items.map((entry) => entry.status)).toEqual(['converted', 'converted'])
    expect(store.items.map((entry) => entry.targetTaskId)).toEqual(['task-1', 'task-2'])
    expect(store.pendingItems).toHaveLength(0)
  })

  it('preserves local items when a service call fails', async () => {
    const store = useInboxStore()
    store.$patch({ items: [item('one', 'pending', 'keep me')] })
    serviceMocks.convertInboxItems.mockRejectedValue(new Error('network'))

    await expect(store.convert(['one'], 'map-1', 'root')).rejects.toThrow('network')
    expect(store.items[0]?.content).toBe('keep me')
    expect(store.items[0]?.status).toBe('pending')
  })
})

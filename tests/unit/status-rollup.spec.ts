import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import { useTasksStore } from '@/stores/tasks'
import type { TaskNode } from '@/types/domain'

function task(
  id: string,
  mexId: string,
  status: TaskNode['status'],
  children: TaskNode[] = [],
): TaskNode {
  return {
    id,
    mexId,
    mapId: 'map-1',
    parentId: null,
    title: id,
    status,
    sortOrder: 0,
    completedAt: null,
    children,
  }
}

describe('task status rollup helpers', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('reports child progress and descendants and updates affected tasks in place', () => {
    const child1 = task('child-1', 'mex-1', 'completed')
    child1.parentId = 'root'
    const child2 = task('child-2', 'mex-2', 'todo')
    child2.parentId = 'root'
    const grandchild = task('grandchild', 'mex-3', 'todo')
    grandchild.parentId = 'child-2'
    child2.children = [grandchild]
    const root = task('root', 'mex-root', 'in_progress', [child1, child2])

    const tasks = useTasksStore()
    tasks.$patch({ tree: root })
    const treeRef = tasks.tree

    expect(tasks.hasChildren('root')).toBe(true)
    expect(tasks.hasChildren('child-1')).toBe(false)
    expect(tasks.childProgress('root')).toEqual({ completed: 1, total: 2 })
    expect(tasks.descendantIds('root')).toEqual(['root', 'child-1', 'child-2', 'grandchild'])

    tasks.applyAffectedTasks([
      { id: 'child-2', status: 'completed', completedAt: '2026-12-06T02:00:00.000Z' },
      { id: 'root', status: 'completed', completedAt: '2026-12-06T02:00:00.000Z' },
    ])

    expect(tasks.tree).toBe(treeRef)
    expect(child2.status).toBe('completed')
    expect(root.status).toBe('completed')
    expect(tasks.childProgress('root')).toEqual({ completed: 2, total: 2 })
  })

  it('applies moves and deletions to the existing tree in place', () => {
    const childA = task('a', 'mex-a', 'completed')
    childA.parentId = 'root'
    const moved = task('moved', 'mex-moved', 'completed')
    moved.parentId = 'a'
    childA.children = [moved]
    const childB = task('b', 'mex-b', 'todo')
    childB.parentId = 'root'
    const root = task('root', 'mex-root', 'in_progress', [childA, childB])

    const tasks = useTasksStore()
    tasks.$patch({ tree: root, selectedId: 'mex-moved' })
    const treeRef = tasks.tree

    expect(tasks.childProgress('root')).toEqual({ completed: 1, total: 2 })
    tasks.applyStructureSnapshot(
      [
        { mexId: 'mex-root', parentMexId: null, title: 'root', sortOrder: 0 },
        { mexId: 'mex-a', parentMexId: 'mex-root', title: 'a', sortOrder: 0 },
        { mexId: 'mex-b', parentMexId: 'mex-root', title: 'b', sortOrder: 1 },
        { mexId: 'mex-moved', parentMexId: 'mex-b', title: 'moved', sortOrder: 0 },
      ],
      [],
    )

    expect(tasks.tree).toBe(treeRef)
    expect(childA.children).toEqual([])
    expect(childB.children).toEqual([moved])
    expect(moved.parentId).toBe('b')
    expect(moved.title).toBe('moved')
    expect(tasks.childProgress('a')).toEqual({ completed: 0, total: 0 })
    expect(tasks.childProgress('b')).toEqual({ completed: 1, total: 1 })
    expect(tasks.descendantIds('b')).toEqual(['b', 'moved'])

    tasks.selectedId = 'mex-b'
    tasks.applyStructureSnapshot(
      [
        { mexId: 'mex-root', parentMexId: null, title: 'root', sortOrder: 0 },
        { mexId: 'mex-a', parentMexId: 'mex-root', title: 'a', sortOrder: 0 },
      ],
      [],
    )

    expect(tasks.tree).toBe(treeRef)
    expect(root.children).toEqual([childA])
    expect(tasks.descendantIds('root')).toEqual(['root', 'a'])
    expect(tasks.childProgress('root')).toEqual({ completed: 1, total: 1 })
    expect(tasks.selectedId).toBeNull()
  })
})

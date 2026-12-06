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
})

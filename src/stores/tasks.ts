import { defineStore } from 'pinia'

import { loadTasks } from '@/services/tasks'
import type {
  AffectedTask,
  SaveStatus,
  StructureNode,
  Task,
  TaskNode,
} from '@/types/domain'
import { buildTree } from '@/utils/tree'

interface TaskCacheEntry {
  tree: TaskNode
  revision: number
}

let tasksLoadSeq = 0

function findTask(node: TaskNode, mexId: string): TaskNode | null {
  if (node.mexId === mexId) {
    return node
  }

  for (const child of node.children) {
    const match = findTask(child, mexId)
    if (match) {
      return match
    }
  }

  return null
}

function findTaskById(node: TaskNode, taskId: string): TaskNode | null {
  if (node.id === taskId) {
    return node
  }

  for (const child of node.children) {
    const match = findTaskById(child, taskId)
    if (match) {
      return match
    }
  }

  return null
}

export const useTasksStore = defineStore('tasks', {
  state: () => ({
    currentMapId: null as string | null,
    tree: null as TaskNode | null,
    selectedId: null as string | null,
    loading: false,
    error: null as string | null,
    revision: null as number | null,
    saveStatus: 'idle' as SaveStatus,
    cache: {} as Record<string, TaskCacheEntry>,
  }),

  getters: {
    selectedTask(state): TaskNode | null {
      return state.tree && state.selectedId ? findTask(state.tree, state.selectedId) : null
    },

    taskById(state): (taskId: string) => TaskNode | null {
      return (taskId) => (state.tree ? findTaskById(state.tree, taskId) : null)
    },

    hasChildren(state): (taskId: string) => boolean {
      return (taskId) => {
        const task = state.tree ? findTaskById(state.tree, taskId) : null
        return !!task && task.children.length > 0
      }
    },

    childProgress(state): (taskId: string) => { completed: number; total: number } {
      return (taskId) => {
        const task = state.tree ? findTaskById(state.tree, taskId) : null
        if (!task) {
          return { completed: 0, total: 0 }
        }
        return {
          completed: task.children.filter((child) => child.status === 'completed').length,
          total: task.children.length,
        }
      }
    },

    descendantIds(state): (taskId: string) => string[] {
      return (taskId) => {
        const task = state.tree ? findTaskById(state.tree, taskId) : null
        if (!task) {
          return []
        }

        const ids: string[] = []
        const collect = (node: TaskNode) => {
          ids.push(node.id)
          node.children.forEach(collect)
        }
        collect(task)
        return ids
      }
    },
  },

  actions: {
    async load(mapId: string, revision: number) {
      const requestSeq = ++tasksLoadSeq
      const cached = this.cache[mapId]
      this.loading = true
      this.error = null
      this.currentMapId = mapId
      this.revision = revision
      this.saveStatus = 'idle'
      this.tree = cached?.tree ?? null
      this.selectedId = null

      try {
        const tasks = await loadTasks(mapId)
        const tree = buildTree(tasks)
        if (cached && JSON.stringify(cached.tree) === JSON.stringify(tree)) {
          this.cache[mapId] = { tree: cached.tree, revision }
          return
        }
        this.cache[mapId] = { tree, revision }
        if (requestSeq !== tasksLoadSeq || this.currentMapId !== mapId) {
          return
        }
        this.tree = tree
      } catch (error) {
        if (requestSeq === tasksLoadSeq && this.currentMapId === mapId) {
          if (!cached) this.tree = null
          this.error = error instanceof Error ? error.message : '加载任务失败'
        }
      } finally {
        if (requestSeq === tasksLoadSeq && this.currentMapId === mapId) {
          this.loading = false
        }
      }
    },

    select(mexId: string | null) {
      this.selectedId = mexId
    },

    updateTask(
      taskId: string,
      patch: Partial<Pick<TaskNode, 'status' | 'completedAt'>>,
    ) {
      const task = this.tree ? findTaskById(this.tree, taskId) : null
      if (task) {
        Object.assign(task, patch)
      }
    },

    applyStructureSnapshot(snapshot: StructureNode[], newTasks: Task[]) {
      if (!this.tree) {
        return
      }

      const existingByMexId = new Map<string, TaskNode>()
      const collectExisting = (node: TaskNode) => {
        existingByMexId.set(node.mexId, node)
        node.children.forEach(collectExisting)
      }
      collectExisting(this.tree)

      const newByMexId = new Map(newTasks.map((task) => [task.mexId, task]))
      const nodesByMexId = new Map<string, TaskNode>()

      for (const item of snapshot) {
        const existing = existingByMexId.get(item.mexId)
        if (existing) {
          existing.title = item.title
          existing.sortOrder = item.sortOrder
          nodesByMexId.set(item.mexId, existing)
          continue
        }

        const added = newByMexId.get(item.mexId)
        if (added) {
          nodesByMexId.set(item.mexId, {
            ...added,
            title: item.title,
            sortOrder: item.sortOrder,
            children: [],
          })
        }
      }

      nodesByMexId.forEach((node) => {
        node.children.splice(0, node.children.length)
      })

      for (const item of snapshot) {
        const node = nodesByMexId.get(item.mexId)
        if (!node) {
          continue
        }
        const parent = item.parentMexId ? nodesByMexId.get(item.parentMexId) ?? null : null
        node.parentId = parent?.id ?? null
        parent?.children.push(node)
      }

      nodesByMexId.forEach((parent) => {
        parent.children.sort(
          (a, b) => a.sortOrder - b.sortOrder || a.mexId.localeCompare(b.mexId),
        )
      })

      if (this.selectedId && !nodesByMexId.has(this.selectedId)) {
        this.selectedId = null
      }
      if (this.currentMapId) {
        this.cache[this.currentMapId] = {
          tree: this.tree,
          revision: this.revision ?? this.cache[this.currentMapId]?.revision ?? 0,
        }
      }
    },

    applyAffectedTasks(affectedTasks: AffectedTask[]) {
      if (!this.tree) {
        return
      }
      for (const affected of affectedTasks) {
        const task = findTaskById(this.tree, affected.id)
        if (task) {
          task.status = affected.status
          task.completedAt = affected.completedAt
        }
      }
    },

    setRevision(revision: number) {
      this.revision = revision
      if (this.currentMapId && this.tree) {
        this.cache[this.currentMapId] = {
          tree: this.tree,
          revision,
        }
      }
    },

    setSaveStatus(status: SaveStatus) {
      this.saveStatus = status
    },

    clear() {
      tasksLoadSeq += 1
      this.currentMapId = null
      this.tree = null
      this.selectedId = null
      this.loading = false
      this.error = null
      this.revision = null
      this.saveStatus = 'idle'
    },

    reset() {
      tasksLoadSeq += 1
      this.currentMapId = null
      this.tree = null
      this.selectedId = null
      this.loading = false
      this.error = null
      this.revision = null
      this.saveStatus = 'idle'
      this.cache = {}
    },
  },
})

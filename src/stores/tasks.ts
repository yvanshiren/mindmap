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
      this.loading = true
      this.error = null
      this.currentMapId = mapId
      this.revision = revision
      this.saveStatus = 'idle'
      this.tree = null
      this.selectedId = null

      try {
        const tasks = await loadTasks(mapId)
        this.tree = buildTree(tasks)
      } catch (error) {
        this.tree = null
        this.error = error instanceof Error ? error.message : '加载任务失败'
      } finally {
        this.loading = false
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

    mergeTasks(tasks: Task[]) {
      if (!this.tree || tasks.length === 0) {
        return
      }

      const existingByMexId = new Set<string>()
      const existingById = new Map<string, TaskNode>()
      const collectExisting = (node: TaskNode) => {
        existingByMexId.add(node.mexId)
        existingById.set(node.id, node)
        node.children.forEach(collectExisting)
      }
      collectExisting(this.tree)

      const added = tasks
        .filter((task) => !existingByMexId.has(task.mexId))
        .map((task) => ({ ...task, children: [] as TaskNode[] }))
      const addedById = new Map(added.map((node) => [node.id, node]))
      const touchedParents = new Set<TaskNode>()

      for (const node of added) {
        if (node.parentId === null) {
          continue
        }
        const parent = existingById.get(node.parentId) ?? addedById.get(node.parentId)
        if (parent) {
          parent.children.push(node)
          touchedParents.add(parent)
        }
      }

      touchedParents.forEach((parent) => {
        parent.children.sort(
          (a, b) => a.sortOrder - b.sortOrder || a.mexId.localeCompare(b.mexId),
        )
      })
    },

    updateTaskTitles(nodes: StructureNode[]) {
      if (!this.tree) {
        return
      }
      for (const node of nodes) {
        const task = findTask(this.tree, node.mexId)
        if (task) {
          task.title = node.title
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
    },

    setSaveStatus(status: SaveStatus) {
      this.saveStatus = status
    },

    clear() {
      this.currentMapId = null
      this.tree = null
      this.selectedId = null
      this.loading = false
      this.error = null
      this.revision = null
      this.saveStatus = 'idle'
    },

    reset() {
      this.currentMapId = null
      this.tree = null
      this.selectedId = null
      this.loading = false
      this.error = null
      this.revision = null
      this.saveStatus = 'idle'
    },
  },
})

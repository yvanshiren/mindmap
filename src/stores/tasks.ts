import { defineStore } from 'pinia'

import { loadTasks } from '@/services/tasks'
import type { SaveStatus, TaskNode } from '@/types/domain'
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

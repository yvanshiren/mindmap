import { defineStore } from 'pinia'

import {
  createMap as createMapRequest,
  deleteMap as deleteMapRequest,
  listMaps,
  renameMap as renameMapRequest,
  updateLayout as updateLayoutRequest,
} from '@/services/maps'
import type { AffectedTask, TaskMap, TaskMapLayout } from '@/types/domain'

let mapsLoadSeq = 0

export const useMapsStore = defineStore('maps', {
  state: () => ({
    list: [] as TaskMap[],
    currentId: null as string | null,
    loading: false,
    creating: false,
  }),

  getters: {
    activeMaps(state): TaskMap[] {
      return state.list.filter((map) => map.rootStatus !== 'completed')
    },

    completedMaps(state): TaskMap[] {
      return state.list
        .filter((map) => map.rootStatus === 'completed')
        .sort(
          (a, b) =>
            Date.parse(b.rootCompletedAt ?? b.updatedAt) -
            Date.parse(a.rootCompletedAt ?? a.updatedAt),
        )
    },
  },

  actions: {
    async load() {
      const requestSeq = ++mapsLoadSeq
      this.loading = true

      try {
        const maps = await listMaps()
        if (requestSeq !== mapsLoadSeq) {
          return
        }
        this.list = maps
        if (this.currentId && !this.list.some((map) => map.id === this.currentId)) {
          this.currentId = null
        }
      } finally {
        if (requestSeq === mapsLoadSeq) {
          this.loading = false
        }
      }
    },

    async create(title: string): Promise<TaskMap | null> {
      if (this.creating) {
        return null
      }

      this.creating = true
      this.loading = true

      try {
        const map = await createMapRequest(title)
        mapsLoadSeq += 1
        this.list.unshift(map)
        this.currentId = map.id
        return map
      } finally {
        this.creating = false
        this.loading = false
      }
    },

    async rename(id: string, title: string): Promise<TaskMap> {
      this.loading = true

      try {
        const map = await renameMapRequest(id, title)
        const index = this.list.findIndex((item) => item.id === id)
        if (index >= 0) {
          const existing = this.list[index]
          this.list[index] = {
            ...map,
            rootTaskId: existing.rootTaskId,
            rootStatus: existing.rootStatus,
            rootCompletedAt: existing.rootCompletedAt,
          }
        }
        return map
      } finally {
        this.loading = false
      }
    },

    async remove(id: string): Promise<void> {
      this.loading = true

      try {
        await deleteMapRequest(id)
        this.list = this.list.filter((map) => map.id !== id)
        if (this.currentId === id) {
          this.currentId = null
        }
      } finally {
        this.loading = false
      }
    },

    select(id: string | null) {
      this.currentId = id
    },

    setRevision(id: string, revision: number) {
      const map = this.list.find((item) => item.id === id)
      if (map) {
        map.revision = revision
      }
    },

    async setLayout(id: string, layout: TaskMapLayout) {
      const map = this.list.find((item) => item.id === id)
      if (!map || map.layout === layout) {
        return
      }

      const previous = map.layout
      map.layout = layout
      try {
        await updateLayoutRequest(id, layout)
      } catch (error) {
        map.layout = previous
        throw error
      }
    },

    applyRootStatus(affectedTasks: AffectedTask[]) {
      for (const affected of affectedTasks) {
        const map = this.list.find((item) => item.rootTaskId === affected.id)
        if (map) {
          map.rootStatus = affected.status
          map.rootCompletedAt = affected.completedAt
        }
      }
    },

    reset() {
      mapsLoadSeq += 1
      this.list = []
      this.currentId = null
      this.loading = false
      this.creating = false
    },
  },
})

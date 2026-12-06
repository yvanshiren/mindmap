import { defineStore } from 'pinia'

import {
  createMap as createMapRequest,
  deleteMap as deleteMapRequest,
  listMaps,
  renameMap as renameMapRequest,
  updateLayout as updateLayoutRequest,
} from '@/services/maps'
import type { TaskMap, TaskMapLayout } from '@/types/domain'

export const useMapsStore = defineStore('maps', {
  state: () => ({
    list: [] as TaskMap[],
    currentId: null as string | null,
    loading: false,
  }),

  actions: {
    async load() {
      this.loading = true

      try {
        this.list = await listMaps()
        if (this.currentId && !this.list.some((map) => map.id === this.currentId)) {
          this.currentId = null
        }
      } finally {
        this.loading = false
      }
    },

    async create(title: string): Promise<TaskMap> {
      this.loading = true

      try {
        const map = await createMapRequest(title)
        this.list.unshift(map)
        this.currentId = map.id
        return map
      } finally {
        this.loading = false
      }
    },

    async rename(id: string, title: string): Promise<TaskMap> {
      this.loading = true

      try {
        const map = await renameMapRequest(id, title)
        const index = this.list.findIndex((item) => item.id === id)
        if (index >= 0) {
          this.list[index] = map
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

    reset() {
      this.list = []
      this.currentId = null
      this.loading = false
    },
  },
})

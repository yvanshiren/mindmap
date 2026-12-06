import { defineStore } from 'pinia'

import {
  createMap as createMapRequest,
  deleteMap as deleteMapRequest,
  listMaps,
  renameMap as renameMapRequest,
} from '@/services/maps'
import type { TaskMap } from '@/types/domain'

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

    reset() {
      this.list = []
      this.currentId = null
      this.loading = false
    },
  },
})

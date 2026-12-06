import { defineStore } from 'pinia'

import {
  captureInboxItem,
  convertInboxItems,
  deleteInboxItem,
  listInboxItems,
  updateInboxContent,
  type ConvertInboxResult,
} from '@/services/inbox'
import type { InboxItem } from '@/types/domain'

export const useInboxStore = defineStore('inbox', {
  state: () => ({
    items: [] as InboxItem[],
    loading: false,
  }),

  getters: {
    pendingItems(state): InboxItem[] {
      return state.items.filter((item) => item.status === 'pending')
    },

    convertedItems(state): InboxItem[] {
      return state.items.filter((item) => item.status === 'converted')
    },
  },

  actions: {
    async load() {
      this.loading = true
      try {
        this.items = await listInboxItems()
      } finally {
        this.loading = false
      }
    },

    async capture(content: string) {
      const item = await captureInboxItem(content)
      this.items.unshift(item)
      return item
    },

    async update(id: string, content: string) {
      const updated = await updateInboxContent(id, content)
      const index = this.items.findIndex((item) => item.id === id)
      if (index >= 0) {
        this.items[index] = updated
      }
      return updated
    },

    async remove(id: string) {
      await deleteInboxItem(id)
      this.items = this.items.filter((item) => item.id !== id)
    },

    async convert(
      ids: string[],
      mapId: string,
      parentMexId?: string,
    ): Promise<ConvertInboxResult> {
      const result = await convertInboxItems(ids, mapId, parentMexId)
      ids.forEach((id, index) => {
        const item = this.items.find((entry) => entry.id === id)
        if (item) {
          item.status = 'converted'
          item.targetTaskId = result.tasks[index]?.id ?? null
        }
      })
      return result
    },

    reset() {
      this.items = []
      this.loading = false
    },
  },
})

import { defineStore } from 'pinia'

import {
  captureInboxItem,
  convertInboxItemToNewMap,
  convertInboxItems,
  deleteInboxItem,
  listInboxItems,
  updateInboxContent,
  type ConvertInboxResult,
  type ConvertInboxToNewMapResult,
} from '@/services/inbox'
import type { InboxItem } from '@/types/domain'

export const useInboxStore = defineStore('inbox', {
  state: () => ({
    items: [] as InboxItem[],
    loading: false,
    // UI selection: one item drives the main detail area, while a set of
    // pending ids drives batch conversion.
    selectedId: null as string | null,
    selectedIds: [] as string[],
  }),

  getters: {
    pendingItems(state): InboxItem[] {
      return state.items.filter((item) => item.status === 'pending')
    },

    convertedItems(state): InboxItem[] {
      return state.items.filter((item) => item.status === 'converted')
    },

    selectedItem(state): InboxItem | null {
      return state.items.find((item) => item.id === state.selectedId) ?? null
    },

    allPendingSelected(state): boolean {
      const pending = state.items.filter((item) => item.status === 'pending')
      return pending.length > 0 && pending.every((item) => state.selectedIds.includes(item.id))
    },
  },

  actions: {
    async load() {
      this.loading = true
      try {
        this.items = await listInboxItems()
        this.pruneSelection()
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
      this.pruneSelection()
    },

    select(id: string | null) {
      this.selectedId = id && this.items.some((item) => item.id === id) ? id : null
    },

    toggleSelected(id: string, selected?: boolean) {
      const isPending = this.items.some(
        (item) => item.id === id && item.status === 'pending',
      )
      if (!isPending) {
        this.selectedIds = this.selectedIds.filter((entry) => entry !== id)
        return
      }

      const shouldSelect = selected ?? !this.selectedIds.includes(id)
      if (shouldSelect) {
        if (!this.selectedIds.includes(id)) {
          this.selectedIds = [...this.selectedIds, id]
        }
      } else {
        this.selectedIds = this.selectedIds.filter((entry) => entry !== id)
      }
    },

    toggleAllPending() {
      const pendingIds = this.pendingItems.map((item) => item.id)
      const allSelected =
        pendingIds.length > 0 && pendingIds.every((id) => this.selectedIds.includes(id))
      this.selectedIds = allSelected ? [] : pendingIds
    },

    clearSelection() {
      this.selectedId = null
      this.selectedIds = []
    },

    pruneSelection() {
      const pendingIds = new Set(this.pendingItems.map((item) => item.id))
      this.selectedIds = this.selectedIds.filter((id) => pendingIds.has(id))
      if (this.selectedId && !this.items.some((item) => item.id === this.selectedId)) {
        this.selectedId = null
      }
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
      this.pruneSelection()
      return result
    },

    async convertToNewMap(id: string): Promise<ConvertInboxToNewMapResult> {
      const result = await convertInboxItemToNewMap(id)
      const item = this.items.find((entry) => entry.id === id)
      if (item) {
        item.status = 'converted'
        item.targetTaskId = result.rootTask.id
      }
      this.pruneSelection()
      return result
    },

    reset() {
      this.items = []
      this.loading = false
      this.selectedId = null
      this.selectedIds = []
    },
  },
})

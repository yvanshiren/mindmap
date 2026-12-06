import { defineStore } from 'pinia'

export const useUiStore = defineStore('ui', {
  state: () => ({
    sidebarCollapsed: false,
    detailPanelCollapsed: false,
    globalLoading: false,
    quickCaptureOpen: false,
  }),

  actions: {
    toggleSidebar() {
      this.sidebarCollapsed = !this.sidebarCollapsed
    },

    setSidebarCollapsed(collapsed: boolean) {
      this.sidebarCollapsed = collapsed
    },

    toggleDetailPanel() {
      this.detailPanelCollapsed = !this.detailPanelCollapsed
    },

    setDetailPanelCollapsed(collapsed: boolean) {
      this.detailPanelCollapsed = collapsed
    },

    setGlobalLoading(loading: boolean) {
      this.globalLoading = loading
    },

    openQuickCapture() {
      this.quickCaptureOpen = true
    },

    closeQuickCapture() {
      this.quickCaptureOpen = false
    },
  },
})

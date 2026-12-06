import { defineStore } from 'pinia'

export const useUiStore = defineStore('ui', {
  state: () => ({
    sidebarCollapsed: false,
    detailPanelCollapsed: false,
    globalLoading: false,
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
  },
})

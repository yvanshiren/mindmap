import { defineStore } from 'pinia'

const SIDEBAR_WIDTH_KEY = 'mindmap.sidebarWidth'
const DETAIL_WIDTH_KEY = 'mindmap.detailWidth'

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function readWidth(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === 'undefined') {
    return fallback
  }
  const stored = Number(window.localStorage.getItem(key))
  return Number.isFinite(stored) && stored > 0 ? clamp(stored, min, max) : fallback
}

function persistWidth(key: string, value: number) {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(key, String(value))
  }
}

export const useUiStore = defineStore('ui', {
  state: () => ({
    sidebarCollapsed: false,
    detailPanelCollapsed: false,
    globalLoading: false,
    quickCaptureOpen: false,
    sidebarWidth: readWidth(SIDEBAR_WIDTH_KEY, 248, 200, 320),
    detailWidth: readWidth(DETAIL_WIDTH_KEY, 320, 280, 480),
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

    setSidebarWidth(width: number) {
      this.sidebarWidth = clamp(Math.round(width), 200, 320)
      persistWidth(SIDEBAR_WIDTH_KEY, this.sidebarWidth)
    },

    setDetailWidth(width: number) {
      this.detailWidth = clamp(Math.round(width), 280, 480)
      persistWidth(DETAIL_WIDTH_KEY, this.detailWidth)
    },

    resetSidebarWidth() {
      this.setSidebarWidth(248)
    },

    resetDetailWidth() {
      this.setDetailWidth(320)
    },

    openQuickCapture() {
      this.quickCaptureOpen = true
    },

    closeQuickCapture() {
      this.quickCaptureOpen = false
    },
  },
})

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useUiStore } from '@/stores/ui'

describe('ui width preferences', () => {
  beforeEach(() => {
    window.localStorage.clear()
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  it('uses defaults and persists clamped panel widths by device', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const store = useUiStore()
    expect(store.sidebarWidth).toBe(248)
    expect(store.detailWidth).toBe(320)

    store.setSidebarWidth(999)
    store.setDetailWidth(100)
    expect(store.sidebarWidth).toBe(320)
    expect(store.detailWidth).toBe(280)
    expect(setItem).toHaveBeenCalledWith('mindmap.sidebarWidth', '320')
    expect(setItem).toHaveBeenCalledWith('mindmap.detailWidth', '280')

    setActivePinia(createPinia())
    const reloaded = useUiStore()
    expect(reloaded.sidebarWidth).toBe(320)
    expect(reloaded.detailWidth).toBe(280)

    reloaded.resetSidebarWidth()
    reloaded.resetDetailWidth()
    expect(reloaded.sidebarWidth).toBe(248)
    expect(reloaded.detailWidth).toBe(320)
  })
})

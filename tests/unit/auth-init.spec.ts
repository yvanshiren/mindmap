import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'

const supabaseMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
}))

vi.mock('@/services/supabase', () => ({
  getSupabaseClient: () => ({
    auth: {
      getSession: supabaseMocks.getSession,
      onAuthStateChange: supabaseMocks.onAuthStateChange,
    },
  }),
}))

import { useAuthStore } from '@/stores/auth'

describe('auth init failure', () => {
  it('resolves and marks the store initialized when getSession throws', async () => {
    setActivePinia(createPinia())
    supabaseMocks.getSession.mockRejectedValueOnce(new Error('network down'))

    const auth = useAuthStore()

    await expect(auth.init()).resolves.toBeUndefined()
    expect(auth.initialized).toBe(true)
    expect(auth.session).toBeNull()
    expect(auth.loading).toBe(false)
    expect(supabaseMocks.onAuthStateChange).not.toHaveBeenCalled()
  })
})

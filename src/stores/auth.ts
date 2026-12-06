import type { Session, User } from '@supabase/supabase-js'
import { defineStore } from 'pinia'

import { getSupabaseClient } from '@/services/supabase'
import { mapAuthError } from '@/utils/errors'

let initPromise: Promise<void> | null = null
let authSubscription: { unsubscribe: () => void } | null = null

export const useAuthStore = defineStore('auth', {
  state: () => ({
    session: null as Session | null,
    user: null as User | null,
    initialized: false,
    loading: false,
  }),

  actions: {
    async init() {
      if (this.initialized) {
        return
      }

      if (!initPromise) {
        initPromise = this.initialize()
      }

      try {
        await initPromise
      } catch {
        this.session = null
        this.user = null
        this.initialized = true
      }
    },

    async initialize() {
      this.loading = true

      try {
        const client = getSupabaseClient()
        const { data, error } = await client.auth.getSession()
        if (error) {
          throw new Error(mapAuthError(error, '无法读取登录状态，请刷新页面重试'))
        }

        if (!authSubscription) {
          const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
            this.session = session
            this.user = session?.user ?? null
          })
          authSubscription = listener.subscription
        }

        this.session = data.session
        this.user = data.session?.user ?? null
      } catch {
        this.session = null
        this.user = null
      } finally {
        this.initialized = true
        this.loading = false
      }
    },

    async signIn(email: string, password: string): Promise<Session> {
      this.loading = true

      try {
        const { data, error } = await getSupabaseClient().auth.signInWithPassword({
          email: email.trim(),
          password,
        })
        if (error) {
          throw new Error(mapAuthError(error, '登录失败，请稍后重试'))
        }

        this.session = data.session
        this.user = data.user
        return data.session
      } finally {
        this.loading = false
      }
    },

    async signUp(email: string, password: string): Promise<Session | null> {
      this.loading = true

      try {
        const { data, error } = await getSupabaseClient().auth.signUp({
          email: email.trim(),
          password,
        })
        if (error) {
          throw new Error(mapAuthError(error, '注册失败，请稍后重试'))
        }

        this.session = data.session
        this.user = data.session?.user ?? data.user ?? null
        return data.session
      } finally {
        this.loading = false
      }
    },

    async signOut() {
      this.loading = true

      try {
        const { error } = await getSupabaseClient().auth.signOut({ scope: 'local' })
        if (error) {
          throw new Error(mapAuthError(error, '退出登录失败，请稍后重试'))
        }
      } finally {
        this.session = null
        this.user = null
        this.loading = false
      }
    },
  },
})

import { fileURLToPath, URL } from 'node:url'

import vue from '@vitejs/plugin-vue'
import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    // Keep a single Pinia/Vue module instance; otherwise store tests activate one
    // copy while the store reads another and throw "no active Pinia".
    dedupe: ['pinia', 'vue'],
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    exclude: [...configDefaults.exclude, 'tests/integration/**', 'tests/e2e/**'],
  },
})

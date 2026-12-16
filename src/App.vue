<script setup lang="ts">
import { watch } from 'vue'
import { RouterView } from 'vue-router'

import DesktopBallBridge from '@/desktop/DesktopBallBridge.vue'
import { isTauriDesktop } from '@/desktop/tauri'
import { useAuthStore } from '@/stores/auth'
import { useInboxStore } from '@/stores/inbox'
import { useMapsStore } from '@/stores/maps'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import { useUiStore } from '@/stores/ui'

const desktopEnabled = isTauriDesktop()
const auth = useAuthStore()
const inbox = useInboxStore()
const maps = useMapsStore()
const session = useSessionStore()
const tasks = useTasksStore()
const ui = useUiStore()

watch(
  () => auth.session,
  (authSession) => {
    if (!authSession) {
      maps.reset()
      inbox.reset()
      session.reset()
      tasks.reset()
      ui.closeQuickCapture()
    }
  },
)
</script>

<template>
  <RouterView />
  <DesktopBallBridge v-if="desktopEnabled" />
</template>

<script setup lang="ts">
import { watch } from 'vue'
import { RouterView } from 'vue-router'

import { useAuthStore } from '@/stores/auth'
import { useInboxStore } from '@/stores/inbox'
import { useMapsStore } from '@/stores/maps'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'

const auth = useAuthStore()
const inbox = useInboxStore()
const maps = useMapsStore()
const session = useSessionStore()
const tasks = useTasksStore()

watch(
  () => auth.session,
  (authSession) => {
    if (!authSession) {
      maps.reset()
      inbox.reset()
      session.reset()
      tasks.reset()
    }
  },
)
</script>

<template>
  <RouterView />
</template>

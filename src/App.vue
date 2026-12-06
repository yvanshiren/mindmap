<script setup lang="ts">
import { watch } from 'vue'
import { RouterView } from 'vue-router'

import { useAuthStore } from '@/stores/auth'
import { useMapsStore } from '@/stores/maps'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'

const auth = useAuthStore()
const maps = useMapsStore()
const session = useSessionStore()
const tasks = useTasksStore()

watch(
  () => auth.session,
  (authSession) => {
    if (!authSession) {
      maps.reset()
      session.reset()
      tasks.reset()
    }
  },
)
</script>

<template>
  <RouterView />
</template>

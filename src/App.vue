<script setup lang="ts">
import { watch } from 'vue'
import { RouterView } from 'vue-router'

import { useAuthStore } from '@/stores/auth'
import { useMapsStore } from '@/stores/maps'
import { useTasksStore } from '@/stores/tasks'

const auth = useAuthStore()
const maps = useMapsStore()
const tasks = useTasksStore()

watch(
  () => auth.session,
  (session) => {
    if (!session) {
      maps.reset()
      tasks.reset()
    }
  },
)
</script>

<template>
  <RouterView />
</template>

import { createRouter, createWebHistory } from 'vue-router'

import { useAuthStore } from '@/stores/auth'
import LoginView from '@/views/LoginView.vue'
import PlaceholderView from '@/views/PlaceholderView.vue'
import TodoView from '@/views/TodoView.vue'
import WorkspaceView from '@/views/WorkspaceView.vue'

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
    title?: string
    placeholder?: string
  }
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginView,
    },
    {
      path: '/',
      redirect: '/workspace',
    },
    {
      path: '/workspace',
      name: 'workspace',
      component: WorkspaceView,
      meta: {
        requiresAuth: true,
        title: '任务空间',
        placeholder: '任务空间与思维导图将在 P3 实现。',
      },
    },
    {
      path: '/todo',
      name: 'todo',
      component: TodoView,
      meta: {
        requiresAuth: true,
        title: '待办',
      },
    },
    {
      path: '/inbox',
      redirect: '/todo',
    },
    {
      path: '/review',
      name: 'review',
      component: PlaceholderView,
      meta: {
        requiresAuth: true,
        title: '每日复盘',
        placeholder: '每日复盘将在 P6 实现。',
      },
    },
    {
      path: '/settings',
      name: 'settings',
      component: PlaceholderView,
      meta: {
        requiresAuth: true,
        title: '设置',
        placeholder: '设置功能将在后续阶段实现。',
      },
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/workspace',
    },
  ],
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()

  if (!auth.initialized) {
    try {
      await auth.init()
    } catch {
      return to.name === 'login' ? true : { path: '/login', query: { redirect: to.fullPath } }
    }
  }

  if (to.name === 'login') {
    return auth.session ? { path: '/workspace' } : true
  }

  if (to.meta.requiresAuth && !auth.session) {
    return {
      path: '/login',
      query: { redirect: to.fullPath },
    }
  }

  return true
})

export default router

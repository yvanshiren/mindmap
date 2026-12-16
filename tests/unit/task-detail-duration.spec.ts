import { shallowMount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('element-plus', () => ({
  ElMessage: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}))

vi.mock('@/services/workSessions', () => ({
  deleteWorkSession: vi.fn(),
  getActiveSession: vi.fn(),
  listSessionsForTaskIds: vi.fn(),
  pauseActiveSession: vi.fn(),
  setTaskStatus: vi.fn(),
  startWorkSession: vi.fn(),
  updateSessionNote: vi.fn(),
}))

vi.mock('@/services/tasks', () => ({
  loadTasks: vi.fn(),
  loadTasksByMexIds: vi.fn(),
  syncMapStructure: vi.fn(),
}))

import TaskDetail from '@/components/task/TaskDetail.vue'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import type { TaskNode, WorkSession } from '@/types/domain'

function taskNode(
  id: string,
  mexId: string,
  title: string,
  children: TaskNode[] = [],
): TaskNode {
  return {
    id,
    mapId: 'map-1',
    mexId,
    parentId: null,
    title,
    status: 'in_progress',
    sortOrder: 0,
    completedAt: null,
    children,
  }
}

function workSession(
  id: string,
  taskId: string,
  startedAt: string,
  endedAt: string,
): WorkSession {
  return {
    id,
    taskId,
    startedAt,
    endedAt,
    note: null,
    createdAt: startedAt,
  }
}

const root = taskNode('root', 'mex-root', '根任务', [
  taskNode('child', 'mex-child', '子任务'),
])

function defaultSessionState() {
  const session = useSessionStore()
  session.$patch({
    sessions: [],
    sessionsTaskId: null,
    sessionsLoading: false,
    sessionsLoaded: false,
    sessionsError: null,
    serverOffsetMs: 0,
  })
  return session
}

let pinia: ReturnType<typeof createPinia>

function mountDetail(selectedId: string) {
  const tasks = useTasksStore()
  tasks.$patch({ tree: root, selectedId })
  return shallowMount(TaskDetail, {
    global: {
      plugins: [pinia],
      stubs: {
        'el-tag': true,
      },
    },
  })
}

describe('TaskDetail duration loading state', () => {
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    defaultSessionState()
  })

  it('shows a loading indicator instead of <1 分钟 while sessions are not loaded for the task', async () => {
    const wrapper = mountDetail('mex-root')
    const self = wrapper.get('[data-testid="self-duration"]')
    const subtree = wrapper.get('[data-testid="subtree-duration"]')

    expect(self.attributes('data-loading')).toBe('true')
    expect(self.attributes('data-ms')).toBeUndefined()
    expect(self.text()).not.toContain('<1')
    expect(subtree.attributes('data-loading')).toBe('true')
    expect(subtree.attributes('data-ms')).toBeUndefined()
    expect(wrapper.find('[data-testid="self-duration-loading"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="subtree-duration-loading"]').exists()).toBe(true)

    const session = useSessionStore()
    session.$patch({
      sessionsTaskId: 'root',
      sessions: [],
      sessionsLoading: true,
      sessionsLoaded: false,
    })
    await nextTick()
    expect(wrapper.get('[data-testid="self-duration"]').attributes('data-loading')).toBe('true')
    expect(wrapper.text()).not.toContain('<1')
  })

  it('shows loaded own and subtree durations and hides stale values when selecting another task', async () => {
    const own = workSession('own', 'root', '2026-12-01T01:00:00.000Z', '2026-12-01T01:10:00.000Z')
    const child = workSession(
      'child',
      'child',
      '2026-12-01T02:00:00.000Z',
      '2026-12-01T02:05:00.000Z',
    )
    const session = useSessionStore()
    session.$patch({
      sessions: [own, child],
      sessionsTaskId: 'root',
      sessionsLoading: false,
      sessionsLoaded: true,
    })

    const wrapper = mountDetail('mex-root')
    expect(wrapper.get('[data-testid="self-duration"]').attributes('data-ms')).toBe('600000')
    expect(wrapper.get('[data-testid="self-duration"]').text()).toBe('10 分钟')
    expect(wrapper.get('[data-testid="subtree-duration"]').attributes('data-ms')).toBe('900000')
    expect(wrapper.get('[data-testid="subtree-duration"]').text()).toBe('15 分钟')
    expect(wrapper.find('[data-testid="self-duration-loading"]').exists()).toBe(false)

    // Selecting a different task must not expose the previous task's values.
    const tasks = useTasksStore()
    tasks.select('mex-child')
    await nextTick()
    const staleSelf = wrapper.get('[data-testid="self-duration"]')
    expect(staleSelf.attributes('data-loading')).toBe('true')
    expect(staleSelf.attributes('data-ms')).toBeUndefined()
    expect(wrapper.text()).not.toContain('10 分钟')

    session.$patch({
      sessions: [child],
      sessionsTaskId: 'child',
      sessionsLoading: false,
      sessionsLoaded: true,
    })
    await nextTick()
    expect(wrapper.get('[data-testid="self-duration"]').attributes('data-ms')).toBe('300000')
    expect(wrapper.get('[data-testid="self-duration"]').text()).toBe('5 分钟')
    expect(wrapper.get('[data-testid="subtree-duration"]').attributes('data-ms')).toBe('300000')
  })

  it('resolves a task with zero sessions to <1 分钟 only after loading completes', async () => {
    const session = useSessionStore()
    session.$patch({
      sessions: [],
      sessionsTaskId: 'child',
      sessionsLoading: true,
      sessionsLoaded: false,
    })
    const wrapper = mountDetail('mex-child')

    expect(wrapper.get('[data-testid="self-duration"]').attributes('data-loading')).toBe('true')
    expect(wrapper.text()).not.toContain('<1')

    session.$patch({
      sessions: [],
      sessionsLoading: false,
      sessionsLoaded: true,
    })
    await nextTick()
    const self = wrapper.get('[data-testid="self-duration"]')
    expect(self.attributes('data-loading')).toBeUndefined()
    expect(self.attributes('data-ms')).toBe('0')
    expect(self.text()).toBe('<1 分钟')
    expect(wrapper.get('[data-testid="subtree-duration"]').text()).toBe('<1 分钟')
  })

  it('shows an error placeholder instead of a fake duration when the initial load fails', async () => {
    const session = useSessionStore()
    session.$patch({
      sessions: [],
      sessionsTaskId: 'child',
      sessionsLoading: false,
      sessionsLoaded: false,
      sessionsError: '网络连接失败',
    })
    const wrapper = mountDetail('mex-child')

    const self = wrapper.get('[data-testid="self-duration"]')
    expect(self.attributes('data-loading')).toBeUndefined()
    expect(self.attributes('data-ms')).toBeUndefined()
    expect(self.text()).toBe('—')
    expect(wrapper.text()).not.toContain('<1')
  })
})

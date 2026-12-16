import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import DesktopBallBridge from '@/desktop/DesktopBallBridge.vue'
import type { BallPausePayload, BallState } from '@/desktop/ballState'
import type { TauriWindowFlags } from '@/desktop/tauri'
import { useAuthStore } from '@/stores/auth'
import { useSessionStore } from '@/stores/session'
import type { WorkSession } from '@/types/domain'

const tauri = vi.hoisted(() => {
  const handlers: {
    visibility: ((visible: boolean) => void) | null
    requestState: (() => void) | null
    pause: ((payload: BallPausePayload | null) => void) | null
    focus: ((focused: boolean) => void) | null
    resize: (() => void) | null
  } = {
    visibility: null,
    requestState: null,
    pause: null,
    focus: null,
    resize: null,
  }
  const emittedStates: BallState[] = []
  const emittedNotices: string[] = []
  const visibilityCalls: boolean[] = []
  const api = {
    handlers,
    emittedStates,
    emittedNotices,
    visibilityCalls,
    emitBallNotice: vi.fn(async (text: string) => {
      emittedNotices.push(text)
    }),
    emitBallState: vi.fn(async (state: BallState) => {
      emittedStates.push(state)
    }),
    getMainWindowState: vi.fn(async (): Promise<TauriWindowFlags> => ({
      visible: true,
      focused: true,
      minimized: false,
    })),
    invokeSetBallVisible: vi.fn(async (visible: boolean) => {
      visibilityCalls.push(visible)
    }),
    listenBallPause: vi.fn(async (handler: (payload: BallPausePayload | null) => void) => {
      handlers.pause = handler
      return () => {
        handlers.pause = null
      }
    }),
    listenBallRequestState: vi.fn(async (handler: () => void) => {
      handlers.requestState = handler
      return () => {
        handlers.requestState = null
      }
    }),
    listenMainWindowVisibility: vi.fn(async (handler: (visible: boolean) => void) => {
      handlers.visibility = handler
      return () => {
        handlers.visibility = null
      }
    }),
    onMainWindowFocusChanged: vi.fn(async (handler: (focused: boolean) => void) => {
      handlers.focus = handler
      return () => {
        handlers.focus = null
      }
    }),
    onMainWindowResized: vi.fn(async (handler: () => void) => {
      handlers.resize = handler
      return () => {
        handlers.resize = null
      }
    }),
  }
  return api
})

const services = vi.hoisted(() => ({
  getActiveSession: vi.fn(),
  pauseActiveSession: vi.fn(),
  getTaskTitle: vi.fn(),
}))

vi.mock('element-plus', () => ({
  ElMessage: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}))

vi.mock('@/desktop/tauri', () => ({
  emitBallNotice: tauri.emitBallNotice,
  emitBallState: tauri.emitBallState,
  getMainWindowState: tauri.getMainWindowState,
  invokeSetBallVisible: tauri.invokeSetBallVisible,
  listenBallPause: tauri.listenBallPause,
  listenBallRequestState: tauri.listenBallRequestState,
  listenMainWindowVisibility: tauri.listenMainWindowVisibility,
  onMainWindowFocusChanged: tauri.onMainWindowFocusChanged,
  onMainWindowResized: tauri.onMainWindowResized,
}))

vi.mock('@/services/workSessions', () => ({
  deleteWorkSession: vi.fn(),
  getActiveSession: services.getActiveSession,
  listSessionsForTaskIds: vi.fn(async () => []),
  pauseActiveSession: services.pauseActiveSession,
  setTaskStatus: vi.fn(),
  startWorkSession: vi.fn(),
  updateSessionNote: vi.fn(),
}))

vi.mock('@/services/tasks', () => ({
  getTaskTitle: services.getTaskTitle,
  loadTasks: vi.fn(async () => []),
  loadTasksByMexIds: vi.fn(async () => []),
  syncMapStructure: vi.fn(),
}))

const wrappers: VueWrapper[] = []

const activeSession: WorkSession = {
  id: 'session-1',
  taskId: 'task-1',
  startedAt: '2026-12-16T01:00:00.000Z',
  endedAt: null,
  note: null,
  createdAt: '2026-12-16T01:00:00.000Z',
}

async function flushAll(rounds = 6): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await flushPromises()
  }
}

function seedAuth(options: { initialized?: boolean } = {}): void {
  const auth = useAuthStore()
  auth.$patch({
    initialized: options.initialized ?? true,
    session: { user: { id: 'user-1' } } as never,
    user: { id: 'user-1' } as never,
  })
}

async function mountBridge(): Promise<VueWrapper> {
  const pinia = createPinia()
  setActivePinia(pinia)
  seedAuth()
  const wrapper = mount(DesktopBallBridge, {
    global: {
      plugins: [pinia],
    },
  })
  wrappers.push(wrapper)
  await flushAll()
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  tauri.handlers.visibility = null
  tauri.handlers.requestState = null
  tauri.handlers.pause = null
  tauri.handlers.focus = null
  tauri.handlers.resize = null
  tauri.emittedStates.length = 0
  tauri.emittedNotices.length = 0
  tauri.visibilityCalls.length = 0
  tauri.getMainWindowState.mockResolvedValue({ visible: true, focused: true, minimized: false })
  tauri.emitBallState.mockImplementation(async (state: BallState) => {
    tauri.emittedStates.push(state)
  })
  tauri.emitBallNotice.mockImplementation(async (text: string) => {
    tauri.emittedNotices.push(text)
  })
  tauri.invokeSetBallVisible.mockImplementation(async (visible: boolean) => {
    tauri.visibilityCalls.push(visible)
  })
  services.getActiveSession.mockResolvedValue(null)
  services.pauseActiveSession.mockResolvedValue({
    session: null,
    serverNow: new Date().toISOString(),
    affectedTasks: [],
  })
  services.getTaskTitle.mockResolvedValue(null)
})

afterEach(() => {
  while (wrappers.length > 0) {
    wrappers.pop()?.unmount()
  }
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('DesktopBallBridge', () => {
  it('initializes auth, refreshes the active session and pushes state with the fetched title', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const auth = useAuthStore()
    auth.$patch({ initialized: false, session: null, user: null })
    const initSpy = vi.spyOn(auth, 'init').mockImplementation(async () => {
      auth.$patch({
        initialized: true,
        session: { user: { id: 'user-1' } } as never,
        user: { id: 'user-1' } as never,
      })
    })

    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')

    const wrapper = mount(DesktopBallBridge, { global: { plugins: [pinia] } })
    wrappers.push(wrapper)
    await flushAll()

    expect(initSpy).toHaveBeenCalledTimes(1)
    expect(services.getActiveSession).toHaveBeenCalledTimes(1)
    expect(tauri.getMainWindowState).toHaveBeenCalled()
    expect(services.getTaskTitle).toHaveBeenCalledWith('task-1')
    expect(tauri.emittedStates.at(-1)).toEqual({
      active: true,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: activeSession.startedAt,
      serverOffsetMs: 0,
    })
    // Main is focused, so the ball stays hidden.
    expect(tauri.visibilityCalls).toEqual([])
  })

  it('falls back to 记录中 when the active task title lookup fails', async () => {
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockRejectedValue(new Error('lookup failed'))

    await mountBridge()

    expect(tauri.emittedStates.at(-1)?.taskTitle).toBe('记录中')
  })

  it('shows the ball on autostart-hidden launch when a session is active', async () => {
    tauri.getMainWindowState.mockResolvedValue({
      visible: false,
      focused: false,
      minimized: false,
    })
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')

    await mountBridge()

    expect(tauri.emittedStates.at(-1)?.active).toBe(true)
    expect(tauri.visibilityCalls).toContain(true)
  })

  it('follows focus, resize/minimize and main-window-visibility changes', async () => {
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    const wrapper = await mountBridge()

    expect(wrapper.exists()).toBe(true)
    expect(tauri.visibilityCalls).toEqual([])

    tauri.getMainWindowState.mockResolvedValue({
      visible: true,
      focused: false,
      minimized: false,
    })
    tauri.handlers.focus?.(false)
    await flushAll()
    expect(tauri.visibilityCalls).toEqual([true])

    tauri.getMainWindowState.mockResolvedValue({
      visible: true,
      focused: true,
      minimized: false,
    })
    tauri.handlers.focus?.(true)
    await flushAll()
    expect(tauri.visibilityCalls).toEqual([true, false])

    tauri.getMainWindowState.mockResolvedValue({
      visible: true,
      focused: true,
      minimized: true,
    })
    tauri.handlers.resize?.()
    await flushAll()
    expect(tauri.visibilityCalls).toEqual([true, false, true])

    tauri.handlers.visibility?.(false)
    await flushAll()
    expect(tauri.visibilityCalls.at(-1)).toBe(true)

    tauri.handlers.visibility?.(true)
    await flushAll()
    expect(tauri.visibilityCalls.at(-1)).toBe(false)
  })

  it('re-emits state when the ball requests it', async () => {
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    await mountBridge()
    const emittedBefore = tauri.emittedStates.length

    tauri.handlers.requestState?.()
    await flushAll()

    expect(tauri.emittedStates.length).toBeGreaterThan(emittedBefore)
    expect(tauri.emittedStates.at(-1)).toMatchObject({
      active: true,
      taskId: 'task-1',
      taskTitle: '写周报',
    })
  })

  it('pauses the active session through the store and hides the ball', async () => {
    tauri.getMainWindowState.mockResolvedValue({
      visible: true,
      focused: false,
      minimized: false,
    })
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    await mountBridge()
    expect(tauri.visibilityCalls.at(-1)).toBe(true)

    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()

    expect(services.pauseActiveSession).toHaveBeenCalledWith('task-1')
    expect(tauri.emittedStates.at(-1)).toMatchObject({
      active: false,
      taskId: null,
      taskTitle: '记录中',
      startedAt: null,
    })
    expect(tauri.visibilityCalls.at(-1)).toBe(false)
  })

  it('keeps the ball visible and sends a notice when pausing fails', async () => {
    tauri.getMainWindowState.mockResolvedValue({
      visible: true,
      focused: false,
      minimized: false,
    })
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    services.pauseActiveSession.mockRejectedValue(new Error('网络连接失败'))

    await mountBridge()
    expect(tauri.visibilityCalls.at(-1)).toBe(true)
    const callsBefore = tauri.visibilityCalls.length

    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()

    expect(tauri.emittedNotices.at(-1)).toBe('网络连接失败')
    expect(tauri.emittedStates.at(-1)).toMatchObject({ active: true, taskId: 'task-1' })
    expect(tauri.visibilityCalls.slice(callsBefore)).not.toContain(false)
  })

  it('reconciles stale state and hides the ball when a pause fails because another device changed the session', async () => {
    tauri.getMainWindowState.mockResolvedValue({
      visible: true,
      focused: false,
      minimized: false,
    })
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    await mountBridge()
    expect(tauri.visibilityCalls.at(-1)).toBe(true)

    services.pauseActiveSession.mockRejectedValue(new Error('当前活动任务已变化，请刷新后重试'))
    services.getActiveSession.mockResolvedValue(null)

    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll(10)

    expect(tauri.emittedNotices.at(-1)).toBe('当前活动任务已变化，请刷新后重试')
    expect(tauri.emittedStates.at(-1)).toMatchObject({ active: false, taskId: null })
    expect(tauri.visibilityCalls.at(-1)).toBe(false)
  })

  it('does not replace the store active session when a focus refresh returns the same session', async () => {
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    await mountBridge()

    const session = useSessionStore()
    const activeReference = session.activeSession
    expect(activeReference).not.toBeNull()
    const refreshSpy = vi.spyOn(session, 'refreshActive')
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000)
    services.getActiveSession.mockResolvedValue({ ...activeSession })

    try {
      tauri.handlers.focus?.(true)
      await flushAll()

      expect(services.getActiveSession).toHaveBeenCalled()
      expect(refreshSpy).not.toHaveBeenCalled()
      expect(session.activeSession).toBe(activeReference)
    } finally {
      nowSpy.mockRestore()
    }
  })

  it('reconciles the store when a focus refresh detects an ended session', async () => {
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    await mountBridge()

    const session = useSessionStore()
    expect(session.activeSession?.taskId).toBe('task-1')
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000)
    services.getActiveSession.mockResolvedValue(null)

    try {
      tauri.handlers.focus?.(true)
      await flushAll(10)

      expect(session.activeSession).toBeNull()
      expect(tauri.emittedStates.at(-1)).toMatchObject({ active: false, taskId: null })
    } finally {
      nowSpy.mockRestore()
    }
  })
})

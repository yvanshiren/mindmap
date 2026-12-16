import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import DesktopBallBridge from '@/desktop/DesktopBallBridge.vue'
import type { BallPausePayload, BallResumePayload, BallState } from '@/desktop/ballState'
import type { TauriWindowFlags } from '@/desktop/tauri'
import { useAuthStore } from '@/stores/auth'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import type { TaskNode, WorkSession } from '@/types/domain'

const tauri = vi.hoisted(() => {
  const handlers: {
    visibility: ((visible: boolean) => void) | null
    ballVisibilityPreference: ((enabled: boolean) => void) | null
    requestState: (() => void) | null
    pause: ((payload: BallPausePayload | null) => void) | null
    resume: ((payload: BallResumePayload | null) => void) | null
    focus: ((focused: boolean) => void) | null
    resize: (() => void) | null
  } = {
    visibility: null,
    ballVisibilityPreference: null,
    requestState: null,
    pause: null,
    resume: null,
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
    getBallVisibilityEnabled: vi.fn(async (): Promise<boolean> => true),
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
    listenBallResume: vi.fn(async (handler: (payload: BallResumePayload | null) => void) => {
      handlers.resume = handler
      return () => {
        handlers.resume = null
      }
    }),
    listenBallVisibilityPreference: vi.fn(async (handler: (enabled: boolean) => void) => {
      handlers.ballVisibilityPreference = handler
      return () => {
        handlers.ballVisibilityPreference = null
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
  startWorkSession: vi.fn(),
  getTaskTitle: vi.fn(),
  getTaskBallInfo: vi.fn(),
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
  getBallVisibilityEnabled: tauri.getBallVisibilityEnabled,
  getMainWindowState: tauri.getMainWindowState,
  invokeSetBallVisible: tauri.invokeSetBallVisible,
  listenBallPause: tauri.listenBallPause,
  listenBallRequestState: tauri.listenBallRequestState,
  listenBallResume: tauri.listenBallResume,
  listenBallVisibilityPreference: tauri.listenBallVisibilityPreference,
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
  startWorkSession: services.startWorkSession,
  updateSessionNote: vi.fn(),
}))

vi.mock('@/services/tasks', () => ({
  getTaskBallInfo: services.getTaskBallInfo,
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

const endedAt = '2026-12-16T01:05:00.000Z'
const endedSession: WorkSession = {
  ...activeSession,
  endedAt,
}

function newActiveSession(taskId: string, startedAt: string): WorkSession {
  return {
    id: 'session-2',
    taskId,
    startedAt,
    endedAt: null,
    note: null,
    createdAt: startedAt,
  }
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

function blurMainWindow(): void {
  tauri.getMainWindowState.mockResolvedValue({
    visible: true,
    focused: false,
    minimized: false,
  })
}

function taskNode(id: string, title: string, status: TaskNode['status']): TaskNode {
  return {
    id,
    mapId: 'map-1',
    mexId: id,
    parentId: null,
    title,
    status,
    sortOrder: 0,
    completedAt: null,
    children: [],
  }
}

function mockPauseSuccess(): void {
  services.pauseActiveSession.mockResolvedValue({
    session: endedSession,
    serverNow: endedAt,
    affectedTasks: [{ id: 'task-1', status: 'on_hold', completedAt: null }],
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  tauri.handlers.visibility = null
  tauri.handlers.ballVisibilityPreference = null
  tauri.handlers.requestState = null
  tauri.handlers.pause = null
  tauri.handlers.resume = null
  tauri.handlers.focus = null
  tauri.handlers.resize = null
  tauri.emittedStates.length = 0
  tauri.emittedNotices.length = 0
  tauri.visibilityCalls.length = 0
  tauri.getBallVisibilityEnabled.mockResolvedValue(true)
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
  services.startWorkSession.mockResolvedValue({
    session: activeSession,
    serverNow: new Date().toISOString(),
    affectedTasks: [],
  })
  services.getTaskTitle.mockResolvedValue(null)
  services.getTaskBallInfo.mockResolvedValue(null)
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
      mode: 'active',
      active: true,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: activeSession.startedAt,
      endedAt: null,
      elapsedMs: null,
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

  it('initializes from the persisted tray preference and stays hidden when disabled', async () => {
    tauri.getBallVisibilityEnabled.mockResolvedValue(false)
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')

    await mountBridge()

    expect(tauri.getBallVisibilityEnabled).toHaveBeenCalled()
    expect(tauri.listenBallVisibilityPreference).toHaveBeenCalled()
    expect(tauri.emittedStates.at(-1)?.active).toBe(true)
    expect(tauri.visibilityCalls).not.toContain(true)
  })

  it('hides immediately when disabled from the tray and ignores auto-show triggers', async () => {
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')

    await mountBridge()
    expect(tauri.visibilityCalls).toEqual([true])

    tauri.handlers.ballVisibilityPreference?.(false)
    await flushAll()
    expect(tauri.visibilityCalls).toEqual([true, false])

    // Focus/visibility changes and state refreshes must not bring the ball back.
    tauri.handlers.visibility?.(false)
    tauri.handlers.focus?.(false)
    services.getActiveSession.mockResolvedValue(
      newActiveSession('task-2', '2026-12-16T01:10:00.000Z'),
    )
    tauri.handlers.requestState?.()
    await flushAll(10)
    expect(tauri.visibilityCalls).toEqual([true, false])
  })

  it('restores automatic visibility when re-enabled from the tray', async () => {
    tauri.getBallVisibilityEnabled.mockResolvedValue(false)
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')

    await mountBridge()
    expect(tauri.visibilityCalls).not.toContain(true)

    tauri.handlers.ballVisibilityPreference?.(true)
    await flushAll()

    expect(tauri.visibilityCalls.at(-1)).toBe(true)
  })

  it('does not show the ball on tray re-enable while the main window is focused', async () => {
    tauri.getBallVisibilityEnabled.mockResolvedValue(false)
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')

    await mountBridge()
    expect(tauri.visibilityCalls).not.toContain(true)

    tauri.handlers.ballVisibilityPreference?.(true)
    await flushAll()
    expect(tauri.visibilityCalls).not.toContain(true)

    blurMainWindow()
    tauri.handlers.focus?.(false)
    await flushAll()
    expect(tauri.visibilityCalls.at(-1)).toBe(true)
  })

  it('ignores a stale preference lookup that resolves after a tray toggle event', async () => {
    let resolvePreference: ((enabled: boolean) => void) | null = null
    tauri.getBallVisibilityEnabled.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          resolvePreference = resolve
        }),
    )
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')

    await mountBridge()
    expect(resolvePreference).not.toBeNull()

    tauri.handlers.ballVisibilityPreference?.(false)
    resolvePreference!(true)
    await flushAll()

    expect(tauri.visibilityCalls).not.toContain(true)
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
      mode: 'active',
      active: true,
      taskId: 'task-1',
      taskTitle: '写周报',
    })
  })

  it('pauses the active session through the store and stays visible in paused state', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(endedAt))
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    mockPauseSuccess()
    await mountBridge()
    expect(tauri.visibilityCalls.at(-1)).toBe(true)

    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()

    expect(services.pauseActiveSession).toHaveBeenCalledWith('task-1')
    expect(tauri.emittedStates.at(-1)).toEqual({
      mode: 'paused',
      active: false,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: activeSession.startedAt,
      endedAt,
      elapsedMs: 5 * 60_000,
      serverOffsetMs: 0,
    })
    expect(tauri.visibilityCalls).not.toContain(false)
    expect(tauri.visibilityCalls.at(-1)).toBe(true)
    nowSpy.mockRestore()
  })

  it('resumes the same paused task from the ball through session.start', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(endedAt))
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    mockPauseSuccess()
    await mountBridge()
    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()
    expect(tauri.emittedStates.at(-1)?.mode).toBe('paused')

    const startedAt = '2026-12-16T01:06:00.000Z'
    const nextSession = newActiveSession('task-1', startedAt)
    services.startWorkSession.mockResolvedValue({
      session: nextSession,
      serverNow: startedAt,
      affectedTasks: [{ id: 'task-1', status: 'in_progress', completedAt: null }],
    })

    tauri.handlers.resume?.({ taskId: 'task-1' })
    await flushAll(10)

    expect(services.startWorkSession).toHaveBeenCalledWith('task-1')
    expect(tauri.emittedStates.at(-1)).toMatchObject({
      mode: 'active',
      active: true,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt,
      endedAt: null,
      elapsedMs: null,
    })
    expect(tauri.visibilityCalls).not.toContain(false)
    const session = useSessionStore()
    expect(session.activeSession).toEqual(nextSession)
    expect(session.activeTask?.title).toBe('写周报')
    expect(session.lastEndedSession).toBeNull()
    nowSpy.mockRestore()
  })

  it('tracks a pause performed from the main UI and keeps the ball visible when main leaves', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(endedAt))
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    mockPauseSuccess()
    await mountBridge()
    expect(tauri.visibilityCalls.at(-1)).toBe(true)

    const session = useSessionStore()
    const result = await session.pause('task-1')
    await flushAll()

    expect(result.ok).toBe(true)
    expect(result.session).toEqual(endedSession)
    expect(tauri.emittedStates.at(-1)).toEqual({
      mode: 'paused',
      active: false,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: activeSession.startedAt,
      endedAt,
      elapsedMs: 5 * 60_000,
      serverOffsetMs: 0,
    })
    expect(tauri.visibilityCalls).not.toContain(false)
    expect(tauri.visibilityCalls.at(-1)).toBe(true)
  })

  it('clears the paused state when another task starts and lets active state win', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(endedAt))
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    mockPauseSuccess()
    await mountBridge()
    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()
    expect(tauri.emittedStates.at(-1)?.mode).toBe('paused')

    const startedAt = '2026-12-16T01:06:00.000Z'
    const nextSession = newActiveSession('task-2', startedAt)
    services.startWorkSession.mockResolvedValue({
      session: nextSession,
      serverNow: startedAt,
      affectedTasks: [],
    })

    const session = useSessionStore()
    const result = await session.start({ id: 'task-2', title: '写方案' })
    await flushAll(10)

    expect(result).toEqual({ ok: true })
    expect(tauri.emittedStates.at(-1)).toMatchObject({
      mode: 'active',
      active: true,
      taskId: 'task-2',
      taskTitle: '写方案',
      startedAt,
    })
    expect(session.activeSession).toEqual(nextSession)
    nowSpy.mockRestore()
  })

  it('lets an active session started on another device replace the paused state', async () => {
    let now = Date.parse(endedAt)
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockImplementation(async (taskId: string) =>
      taskId === 'task-2' ? '写方案' : '写周报',
    )
    mockPauseSuccess()
    await mountBridge()
    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()
    expect(tauri.emittedStates.at(-1)?.mode).toBe('paused')

    now += 5000
    services.getActiveSession.mockResolvedValue(
      newActiveSession('task-2', '2026-12-16T01:06:00.000Z'),
    )
    tauri.handlers.requestState?.()
    await flushAll(10)

    expect(tauri.emittedStates.at(-1)).toMatchObject({
      mode: 'active',
      active: true,
      taskId: 'task-2',
      taskTitle: '写方案',
    })
    expect(services.getTaskBallInfo).not.toHaveBeenCalled()
    expect(tauri.visibilityCalls).not.toContain(false)
  })

  it('clears the paused state when a server refresh finds the task deleted', async () => {
    let now = Date.parse(endedAt)
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    mockPauseSuccess()
    await mountBridge()
    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()
    expect(tauri.emittedStates.at(-1)?.mode).toBe('paused')
    const callsBefore = tauri.visibilityCalls.length

    now += 5000
    services.getActiveSession.mockResolvedValue(null)
    services.getTaskBallInfo.mockResolvedValue(null)
    tauri.handlers.requestState?.()
    await flushAll(10)

    expect(services.getTaskBallInfo).toHaveBeenCalledWith('task-1')
    expect(tauri.emittedStates.at(-1)).toMatchObject({
      mode: 'idle',
      active: false,
      taskId: null,
      taskTitle: '记录中',
    })
    expect(tauri.visibilityCalls.slice(callsBefore)).toContain(false)
  })

  it('clears the paused state when a server refresh reports the task completed or todo', async () => {
    let now = Date.parse(endedAt)
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    mockPauseSuccess()
    await mountBridge()
    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()
    expect(tauri.emittedStates.at(-1)?.mode).toBe('paused')

    now += 5000
    services.getActiveSession.mockResolvedValue(null)
    services.getTaskBallInfo.mockResolvedValue({
      id: 'task-1',
      title: '写周报',
      status: 'completed',
      mapId: 'map-1',
    })
    tauri.handlers.requestState?.()
    await flushAll(10)

    expect(tauri.emittedStates.at(-1)).toMatchObject({
      mode: 'idle',
      active: false,
      taskId: null,
    })
    expect(tauri.visibilityCalls.at(-1)).toBe(false)
  })

  it('keeps the paused state and refreshes its title when validation returns on_hold', async () => {
    let now = Date.parse(endedAt)
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    mockPauseSuccess()
    await mountBridge()
    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()

    now += 5000
    services.getActiveSession.mockResolvedValue(null)
    services.getTaskBallInfo.mockResolvedValue({
      id: 'task-1',
      title: '写周报（改名）',
      status: 'on_hold',
      mapId: 'map-1',
    })
    tauri.handlers.requestState?.()
    await flushAll(10)

    expect(tauri.emittedStates.at(-1)).toEqual({
      mode: 'paused',
      active: false,
      taskId: 'task-1',
      taskTitle: '写周报（改名）',
      startedAt: activeSession.startedAt,
      endedAt,
      elapsedMs: 5 * 60_000,
      serverOffsetMs: 0,
    })
    expect(tauri.visibilityCalls).not.toContain(false)
  })

  it('clears the paused state when the paused task is completed in the main UI', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(endedAt))
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    mockPauseSuccess()
    await mountBridge()

    const tasks = useTasksStore()
    tasks.$patch({
      currentMapId: 'map-1',
      revision: 1,
      tree: taskNode('task-1', '写周报', 'in_progress'),
    })
    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()
    expect(tauri.emittedStates.at(-1)?.mode).toBe('paused')
    expect(tauri.visibilityCalls.at(-1)).toBe(true)

    tasks.updateTask('task-1', { status: 'completed', completedAt: endedAt })
    await flushAll()

    expect(tauri.emittedStates.at(-1)).toMatchObject({ mode: 'idle', active: false })
    expect(tauri.visibilityCalls.at(-1)).toBe(false)
    expect(services.getTaskBallInfo).not.toHaveBeenCalled()
  })

  it('clears the paused state when the paused task is deleted from the loaded map', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(endedAt))
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    mockPauseSuccess()
    await mountBridge()

    const tasks = useTasksStore()
    tasks.$patch({
      currentMapId: 'map-1',
      revision: 1,
      tree: taskNode('task-1', '写周报', 'in_progress'),
    })
    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()
    expect(tauri.emittedStates.at(-1)?.mode).toBe('paused')

    tasks.$patch({ tree: taskNode('task-other', '其他任务', 'in_progress') })
    await flushAll()

    expect(tauri.emittedStates.at(-1)).toMatchObject({ mode: 'idle', active: false })
    expect(tauri.visibilityCalls.at(-1)).toBe(false)
  })

  it('keeps the paused state and sends a notice when resume fails', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(endedAt))
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    mockPauseSuccess()
    await mountBridge()
    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()
    expect(tauri.emittedStates.at(-1)?.mode).toBe('paused')

    services.getActiveSession.mockResolvedValue(null)
    services.getTaskBallInfo.mockResolvedValue({
      id: 'task-1',
      title: '写周报',
      status: 'on_hold',
      mapId: 'map-1',
    })
    services.startWorkSession.mockRejectedValue(new Error('网络连接失败'))

    tauri.handlers.resume?.({ taskId: 'task-1' })
    await flushAll(10)

    expect(services.startWorkSession).toHaveBeenCalledWith('task-1')
    expect(tauri.emittedNotices.at(-1)).toBe('网络连接失败')
    expect(tauri.emittedStates.at(-1)).toMatchObject({
      mode: 'paused',
      active: false,
      taskId: 'task-1',
      taskTitle: '写周报',
    })
    expect(tauri.visibilityCalls).not.toContain(false)
    expect(useSessionStore().activeSession).toBeNull()
  })

  it('keeps the ball visible and sends a notice when pausing fails', async () => {
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    services.pauseActiveSession.mockRejectedValue(new Error('网络连接失败'))

    await mountBridge()
    expect(tauri.visibilityCalls.at(-1)).toBe(true)
    const callsBefore = tauri.visibilityCalls.length

    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll()

    expect(tauri.emittedNotices.at(-1)).toBe('网络连接失败')
    expect(tauri.emittedStates.at(-1)).toMatchObject({
      mode: 'active',
      active: true,
      taskId: 'task-1',
    })
    expect(tauri.visibilityCalls.slice(callsBefore)).not.toContain(false)
  })

  it('reconciles stale state and hides the ball when a pause fails because another device changed the session', async () => {
    blurMainWindow()
    services.getActiveSession.mockResolvedValue(activeSession)
    services.getTaskTitle.mockResolvedValue('写周报')
    await mountBridge()
    expect(tauri.visibilityCalls.at(-1)).toBe(true)

    services.pauseActiveSession.mockRejectedValue(new Error('当前活动任务已变化，请刷新后重试'))
    services.getActiveSession.mockResolvedValue(null)

    tauri.handlers.pause?.({ taskId: 'task-1' })
    await flushAll(10)

    expect(tauri.emittedNotices.at(-1)).toBe('当前活动任务已变化，请刷新后重试')
    expect(tauri.emittedStates.at(-1)).toMatchObject({
      mode: 'idle',
      active: false,
      taskId: null,
    })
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
      expect(tauri.emittedStates.at(-1)).toMatchObject({
        mode: 'idle',
        active: false,
        taskId: null,
      })
    } finally {
      nowSpy.mockRestore()
    }
  })
})

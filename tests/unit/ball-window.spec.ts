import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import BallWindow from '@/desktop/BallWindow.vue'
import {
  BALL_POSITION_STORAGE_KEY,
  readStoredBallPosition,
  writeStoredBallPosition,
} from '@/desktop/ballGeometry'
import type { BallNotice, BallState } from '@/desktop/ballState'
import type { PhysicalPoint } from '@/desktop/tauri'

const tauri = vi.hoisted(() => {
  const handlers: {
    state: ((state: BallState) => void) | null
    notice: ((notice: BallNotice | string) => void) | null
    focus: ((focused: boolean) => void) | null
    moved: ((position: PhysicalPoint) => void) | null
  } = {
    state: null,
    notice: null,
    focus: null,
    moved: null,
  }

  return {
    handlers,
    emitBallPause: vi.fn(async () => {}),
    emitBallRequestState: vi.fn(async () => {}),
    emitBallResume: vi.fn(async () => {}),
    listenBallState: vi.fn(async (handler: (state: BallState) => void) => {
      handlers.state = handler
      return () => {
        handlers.state = null
      }
    }),
    listenBallNotice: vi.fn(async (handler: (notice: BallNotice | string) => void) => {
      handlers.notice = handler
      return () => {
        handlers.notice = null
      }
    }),
    onBallWindowFocusChanged: vi.fn(async (handler: (focused: boolean) => void) => {
      handlers.focus = handler
      return () => {
        handlers.focus = null
      }
    }),
    onBallWindowMoved: vi.fn(async (handler: (position: PhysicalPoint) => void) => {
      handlers.moved = handler
      return () => {
        handlers.moved = null
      }
    }),
    getBallWindowGeometry: vi.fn(async () => ({
      position: { x: 100, y: 120 },
      scaleFactor: 1,
    })),
    getBallMonitors: vi.fn(async () => [
      { workArea: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    ]),
    setBallWindowBounds: vi.fn(async () => {}),
    startBallWindowDrag: vi.fn(async () => {}),
  }
})

vi.mock('@/desktop/tauri', () => ({
  emitBallPause: tauri.emitBallPause,
  emitBallRequestState: tauri.emitBallRequestState,
  emitBallResume: tauri.emitBallResume,
  getBallMonitors: tauri.getBallMonitors,
  getBallWindowGeometry: tauri.getBallWindowGeometry,
  listenBallNotice: tauri.listenBallNotice,
  listenBallState: tauri.listenBallState,
  onBallWindowFocusChanged: tauri.onBallWindowFocusChanged,
  onBallWindowMoved: tauri.onBallWindowMoved,
  setBallWindowBounds: tauri.setBallWindowBounds,
  startBallWindowDrag: tauri.startBallWindowDrag,
}))

const wrappers: VueWrapper[] = []

const baseState: BallState = {
  mode: 'active',
  active: true,
  taskId: 'task-1',
  taskTitle: '写周报',
  startedAt: '2026-12-16T01:00:00.000Z',
  endedAt: null,
  elapsedMs: null,
  serverOffsetMs: 0,
}

function pointerEvent(
  type: string,
  init: { clientX?: number; clientY?: number; pointerId?: number; button?: number } = {},
): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    clientX: init.clientX ?? 20,
    clientY: init.clientY ?? 20,
  })
  Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 })
  return event
}

async function settle(): Promise<void> {
  await flushPromises()
  await nextTick()
  await flushPromises()
  await nextTick()
}

async function mountBall(options: { stored?: string } = {}): Promise<VueWrapper> {
  if (options.stored) {
    localStorage.setItem(BALL_POSITION_STORAGE_KEY, options.stored)
  }
  const wrapper = mount(BallWindow)
  wrappers.push(wrapper)
  await settle()
  return wrapper
}

async function pushState(wrapper: VueWrapper, partial: Partial<BallState> = {}): Promise<void> {
  tauri.handlers.state?.({ ...baseState, ...partial })
  await settle()
}

async function clickBall(wrapper: VueWrapper): Promise<void> {
  const ball = wrapper.get('[data-testid="ball"]')
  ball.element.dispatchEvent(pointerEvent('pointerdown', { pointerId: 1 }))
  window.dispatchEvent(pointerEvent('pointerup', { pointerId: 1 }))
  await settle()
}

async function waitForCollapsed(wrapper: VueWrapper): Promise<void> {
  await vi.waitFor(
    () => {
      expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="ball"]').exists()).toBe(true)
    },
    { timeout: 600 },
  )
  await settle()
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  tauri.handlers.state = null
  tauri.handlers.notice = null
  tauri.handlers.focus = null
  tauri.handlers.moved = null
  tauri.getBallWindowGeometry.mockResolvedValue({
    position: { x: 100, y: 120 },
    scaleFactor: 1,
  })
  tauri.getBallMonitors.mockResolvedValue([
    { workArea: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
  ])
  tauri.setBallWindowBounds.mockResolvedValue(undefined)
  tauri.startBallWindowDrag.mockResolvedValue(undefined)
  tauri.emitBallPause.mockResolvedValue(undefined)
  tauri.emitBallRequestState.mockResolvedValue(undefined)
  tauri.emitBallResume.mockResolvedValue(undefined)
})

afterEach(() => {
  while (wrappers.length > 0) {
    wrappers.pop()?.unmount()
  }
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('BallWindow', () => {
  it('renders nothing until an active session arrives, then shows a static ball with tooltip', async () => {
    const wrapper = await mountBall()

    expect(wrapper.find('[data-testid="ball"]').exists()).toBe(false)
    expect(tauri.emitBallRequestState).toHaveBeenCalled()

    await pushState(wrapper)
    const ball = wrapper.get('[data-testid="ball"]')
    expect(ball.exists()).toBe(true)
    expect(ball.attributes('title')).toBe('记录中 · 写周报')

    await pushState(wrapper, { taskTitle: '记录中' })
    expect(wrapper.get('[data-testid="ball"]').attributes('title')).toBe('记录中')

    await pushState(wrapper, { active: false, taskId: null, taskTitle: '记录中' })
    expect(wrapper.find('[data-testid="ball"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(false)
  })

  it('expands to a compact card and pauses through the main bridge', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-16T01:05:00.000Z'))
    const wrapper = await mountBall()
    await pushState(wrapper)

    await clickBall(wrapper)
    const card = wrapper.get('[data-testid="ball-card"]')
    expect(card.exists()).toBe(true)
    expect(wrapper.get('[data-testid="ball-title"]').text()).toBe('写周报')
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('5 分钟')
    expect(card.text()).toContain('暂停')
    expect(card.text()).not.toContain('打开主界面')
    expect(card.text()).not.toContain('继续')

    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 100, y: 120 },
      { width: 260, height: 150 },
    )

    const pauseButton = wrapper.get('[data-testid="ball-pause"]')
    await pauseButton.trigger('click')
    expect(tauri.emitBallPause).toHaveBeenCalledWith('task-1')
    expect(pauseButton.attributes('disabled')).toBeDefined()

    vi.useFakeTimers()
    try {
      tauri.handlers.notice?.({ text: '暂停失败，请稍后重试' })
      await nextTick()
      expect(wrapper.get('[data-testid="ball-notice"]').text()).toBe('暂停失败，请稍后重试')
      expect(wrapper.get('[data-testid="ball-pause"]').attributes('disabled')).toBeUndefined()

      vi.advanceTimersByTime(3000)
      await nextTick()
      expect(wrapper.find('[data-testid="ball-notice"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(true)
    } finally {
      vi.useRealTimers()
    }

    await pushState(wrapper, { active: false, taskId: null, taskTitle: '记录中' })
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="ball"]').exists()).toBe(false)
  })

  it('freezes elapsed time while the card is open and recomputes on reopen', async () => {
    let now = Date.parse('2026-12-16T01:05:00.000Z')
    vi.spyOn(Date, 'now').mockImplementation(() => now)

    const wrapper = await mountBall()
    await pushState(wrapper)

    now = Date.parse('2026-12-16T01:05:00.000Z')
    await clickBall(wrapper)
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('5 分钟')

    now = Date.parse('2026-12-16T01:25:00.000Z')
    await pushState(wrapper, { taskTitle: '写周报（改名）' })
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('5 分钟')
    expect(wrapper.get('[data-testid="ball-title"]').text()).toBe('写周报（改名）')

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await waitForCollapsed(wrapper)

    now = Date.parse('2026-12-16T01:30:00.000Z')
    await clickBall(wrapper)
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('30 分钟')
  })

  it('recomputes the frozen elapsed value when a refresh switches the active session', async () => {
    let now = Date.parse('2026-12-16T01:05:00.000Z')
    vi.spyOn(Date, 'now').mockImplementation(() => now)

    const wrapper = await mountBall()
    await pushState(wrapper)
    await clickBall(wrapper)
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('5 分钟')

    now = Date.parse('2026-12-16T01:25:00.000Z')
    await pushState(wrapper, {
      taskId: 'task-2',
      taskTitle: '写方案',
      startedAt: '2026-12-16T01:10:00.000Z',
    })
    expect(wrapper.get('[data-testid="ball-title"]').text()).toBe('写方案')
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('15 分钟')
    expect(wrapper.get('[data-testid="ball-card"]').exists()).toBe(true)
  })

  it('collapses on Escape, outside click and window blur without offering continue', async () => {
    const wrapper = await mountBall()
    await pushState(wrapper)

    await clickBall(wrapper)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await waitForCollapsed(wrapper)
    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 100, y: 120 },
      { width: 64, height: 64 },
    )

    await clickBall(wrapper)
    document.body.dispatchEvent(pointerEvent('pointerdown', { pointerId: 2 }))
    await waitForCollapsed(wrapper)

    await clickBall(wrapper)
    tauri.handlers.focus?.(true)
    await settle()
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(true)
    tauri.handlers.focus?.(false)
    await waitForCollapsed(wrapper)
  })

  it('restores a saved position, clamps it into the monitor, and clamps the expanded card', async () => {
    const wrapper = await mountBall({ stored: JSON.stringify({ version: 1, x: 1900, y: 1070 }) })

    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 1856, y: 1016 },
      { width: 64, height: 64 },
    )

    await pushState(wrapper)
    await clickBall(wrapper)
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(true)
    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 1660, y: 930 },
      { width: 260, height: 150 },
    )

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await waitForCollapsed(wrapper)
    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 1856, y: 1016 },
      { width: 64, height: 64 },
    )
  })

  it('distinguishes click from drag and persists moved positions', async () => {
    tauri.getBallWindowGeometry.mockResolvedValue({
      position: { x: 300, y: 400 },
      scaleFactor: 1,
    })
    const wrapper = await mountBall()
    await pushState(wrapper)

    const ball = wrapper.get('[data-testid="ball"]')
    ball.element.dispatchEvent(
      pointerEvent('pointerdown', { pointerId: 1, clientX: 20, clientY: 20 }),
    )
    window.dispatchEvent(pointerEvent('pointermove', { pointerId: 1, clientX: 40, clientY: 20 }))
    await settle()
    expect(tauri.startBallWindowDrag).toHaveBeenCalledTimes(1)

    window.dispatchEvent(pointerEvent('pointerup', { pointerId: 1, clientX: 40, clientY: 20 }))
    await settle()
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(false)

    tauri.handlers.moved?.({ x: 300, y: 400 })
    await settle()
    expect(readStoredBallPosition()).toEqual({ x: 300, y: 400 })

    await clickBall(wrapper)
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(true)
    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 300, y: 400 },
      { width: 260, height: 150 },
    )
  })

  it('treats movement below the drag threshold as a click', async () => {
    const wrapper = await mountBall()
    await pushState(wrapper)

    const ball = wrapper.get('[data-testid="ball"]')
    ball.element.dispatchEvent(
      pointerEvent('pointerdown', { pointerId: 1, clientX: 20, clientY: 20 }),
    )
    window.dispatchEvent(pointerEvent('pointermove', { pointerId: 1, clientX: 21, clientY: 21 }))
    window.dispatchEvent(pointerEvent('pointerup', { pointerId: 1, clientX: 21, clientY: 21 }))
    await settle()

    expect(tauri.startBallWindowDrag).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(true)
  })

  it('does not write card bounds into the saved ball anchor', async () => {
    writeStoredBallPosition({ x: 100, y: 120 })
    const wrapper = await mountBall()
    await pushState(wrapper)
    await clickBall(wrapper)

    tauri.handlers.moved?.({ x: 1660, y: 930 })
    await settle()
    expect(readStoredBallPosition()).toEqual({ x: 100, y: 120 })
  })

  it('reveals the card only after window bounds settle and fades it out before shrinking', async () => {
    let resolveCardBounds: (() => void) | null = null
    tauri.setBallWindowBounds.mockImplementation(
      (_position: PhysicalPoint, size: { width: number; height: number }) => {
        if (size.width === 260 && size.height === 150) {
          return new Promise<void>((resolve) => {
            resolveCardBounds = resolve
          })
        }
        return Promise.resolve()
      },
    )

    const wrapper = await mountBall()
    await pushState(wrapper)
    await clickBall(wrapper)
    const windowEl = wrapper.get('[data-testid="ball-window"]')

    expect(windowEl.attributes('data-phase')).toBe('entering')
    expect(wrapper.find('[data-testid="ball"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="ball-card"]').classes()).not.toContain('ball-card--visible')
    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 100, y: 120 },
      { width: 260, height: 150 },
    )
    expect(resolveCardBounds).not.toBeNull()

    resolveCardBounds!()
    await vi.waitFor(() => {
      expect(windowEl.attributes('data-phase')).toBe('open')
      expect(wrapper.get('[data-testid="ball-card"]').classes()).toContain('ball-card--visible')
    })
    const card = wrapper.get('[data-testid="ball-card"]')
    expect((card.element as HTMLElement).style.transformOrigin).toBe('32px 32px')

    const callsBeforeCollapse = tauri.setBallWindowBounds.mock.calls.length
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(windowEl.attributes('data-phase')).toBe('closing')
    expect(wrapper.get('[data-testid="ball-card"]').classes()).not.toContain('ball-card--visible')
    expect(wrapper.get('[data-testid="ball-card"]').exists()).toBe(true)

    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(tauri.setBallWindowBounds.mock.calls.length).toBe(callsBeforeCollapse)

    await vi.waitFor(
      () => {
        expect(windowEl.attributes('data-phase')).toBe('idle')
        expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(false)
        expect(wrapper.find('[data-testid="ball"]').exists()).toBe(true)
      },
      { timeout: 500 },
    )
    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 100, y: 120 },
      { width: 64, height: 64 },
    )
  })

  it('sizes and positions collapsed and expanded windows in physical pixels on high-DPI monitors', async () => {
    tauri.getBallMonitors.mockResolvedValue([
      { workArea: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 2 },
    ])
    tauri.getBallWindowGeometry.mockResolvedValue({
      position: { x: 1800, y: 1000 },
      scaleFactor: 2,
    })

    const wrapper = await mountBall()
    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 1792, y: 952 },
      { width: 128, height: 128 },
    )

    await pushState(wrapper)
    await clickBall(wrapper)
    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 1400, y: 780 },
      { width: 520, height: 300 },
    )

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await waitForCollapsed(wrapper)
    expect(tauri.setBallWindowBounds).toHaveBeenLastCalledWith(
      { x: 1792, y: 952 },
      { width: 128, height: 128 },
    )
  })

  it('keeps the card open after pause, switches to 开始, freezes elapsed, and resumes the same task', async () => {
    let now = Date.parse('2026-12-16T01:05:00.000Z')
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const wrapper = await mountBall()
    await pushState(wrapper)

    await clickBall(wrapper)
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('5 分钟')
    const action = wrapper.get('[data-testid="ball-pause"]')
    expect(action.text()).toBe('暂停')
    expect(action.attributes('data-action')).toBe('pause')
    expect(wrapper.get('[data-testid="ball-window"]').attributes('data-mode')).toBe('active')

    await action.trigger('click')
    expect(tauri.emitBallPause).toHaveBeenCalledWith('task-1')
    expect(action.attributes('disabled')).toBeDefined()

    const pausedState: Partial<BallState> = {
      mode: 'paused',
      active: false,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: baseState.startedAt,
      endedAt: '2026-12-16T01:05:00.000Z',
      elapsedMs: 5 * 60_000,
      serverOffsetMs: 0,
    }
    await pushState(wrapper, pausedState)
    const card = wrapper.get('[data-testid="ball-card"]')
    expect(card.exists()).toBe(true)
    expect(wrapper.get('[data-testid="ball-title"]').text()).toBe('写周报')
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('5 分钟')
    expect(action.text()).toBe('开始')
    expect(action.attributes('data-action')).toBe('resume')
    expect(action.attributes('disabled')).toBeUndefined()
    expect(wrapper.get('[data-testid="ball-window"]').attributes('data-mode')).toBe('paused')

    // No ticking: paused elapsed stays frozen even as the clock advances.
    now = Date.parse('2026-12-16T01:30:00.000Z')
    await settle()
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('5 分钟')

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await waitForCollapsed(wrapper)
    const windowEl = wrapper.get('[data-testid="ball-window"]')
    expect(windowEl.attributes('data-mode')).toBe('paused')
    expect(windowEl.classes()).toContain('ball-window--paused')
    expect(wrapper.get('[data-testid="ball"]').attributes('title')).toBe('已暂停 · 写周报')

    await clickBall(wrapper)
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('5 分钟')
    expect(wrapper.get('[data-testid="ball-pause"]').text()).toBe('开始')

    await wrapper.get('[data-testid="ball-pause"]').trigger('click')
    expect(tauri.emitBallResume).toHaveBeenCalledWith('task-1')
    expect(wrapper.get('[data-testid="ball-pause"]').attributes('disabled')).toBeDefined()

    const restartedAt = '2026-12-16T01:30:00.000Z'
    now = Date.parse('2026-12-16T01:31:00.000Z')
    await pushState(wrapper, {
      mode: 'active',
      active: true,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: restartedAt,
      endedAt: null,
      elapsedMs: null,
      serverOffsetMs: 0,
    })
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="ball-pause"]').text()).toBe('暂停')
    expect(wrapper.get('[data-testid="ball-pause"]').attributes('data-action')).toBe('pause')
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('1 分钟')
    expect(wrapper.get('[data-testid="ball-window"]').attributes('data-mode')).toBe('active')
  })

  it('shows 开始 and the frozen elapsed when a paused state is opened from the collapsed ball', async () => {
    let now = Date.parse('2026-12-16T02:00:00.000Z')
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const wrapper = await mountBall()
    await pushState(wrapper, {
      mode: 'paused',
      active: false,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: baseState.startedAt,
      endedAt: '2026-12-16T01:12:00.000Z',
      elapsedMs: 12 * 60_000,
      serverOffsetMs: 0,
    })

    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(false)
    const ball = wrapper.get('[data-testid="ball"]')
    expect(ball.attributes('title')).toBe('已暂停 · 写周报')
    expect(wrapper.get('[data-testid="ball-window"]').attributes('data-mode')).toBe('paused')

    now = Date.parse('2026-12-16T03:00:00.000Z')
    await clickBall(wrapper)
    expect(wrapper.get('[data-testid="ball-title"]').text()).toBe('写周报')
    expect(wrapper.get('[data-testid="ball-elapsed"]').text()).toBe('12 分钟')
    expect(wrapper.get('[data-testid="ball-pause"]').text()).toBe('开始')
  })

  it('shows a notice and keeps 开始 enabled when emitting ball-resume fails', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-16T02:00:00.000Z'))
    tauri.emitBallResume.mockRejectedValueOnce(new Error('emit failed'))
    const wrapper = await mountBall()
    await pushState(wrapper, {
      mode: 'paused',
      active: false,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: baseState.startedAt,
      endedAt: '2026-12-16T01:05:00.000Z',
      elapsedMs: 5 * 60_000,
      serverOffsetMs: 0,
    })

    await clickBall(wrapper)
    await wrapper.get('[data-testid="ball-pause"]').trigger('click')
    await settle()

    expect(tauri.emitBallResume).toHaveBeenCalledWith('task-1')
    expect(wrapper.get('[data-testid="ball-notice"]').text()).toBe('开始失败，请稍后重试')
    expect(wrapper.get('[data-testid="ball-pause"]').text()).toBe('开始')
    expect(wrapper.get('[data-testid="ball-pause"]').attributes('disabled')).toBeUndefined()
  })

  it('collapses and hides when a paused task becomes idle', async () => {
    const wrapper = await mountBall()
    await pushState(wrapper, {
      mode: 'paused',
      active: false,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: baseState.startedAt,
      endedAt: '2026-12-16T01:05:00.000Z',
      elapsedMs: 5 * 60_000,
      serverOffsetMs: 0,
    })
    await clickBall(wrapper)
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(true)

    await pushState(wrapper, {
      mode: 'idle',
      active: false,
      taskId: null,
      taskTitle: '记录中',
      startedAt: null,
      endedAt: null,
      elapsedMs: null,
    })
    expect(wrapper.find('[data-testid="ball-card"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="ball"]').exists()).toBe(false)
  })
})

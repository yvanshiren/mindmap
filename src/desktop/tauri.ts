import type {
  BallNotice,
  BallPausePayload,
  BallResumePayload,
  BallState,
} from '@/desktop/ballState'

export type Unlisten = () => void

export interface TauriWindowFlags {
  visible: boolean
  focused: boolean
  minimized: boolean
}

export interface PhysicalPoint {
  x: number
  y: number
}

export interface BallWindowGeometry {
  position: PhysicalPoint
  scaleFactor: number
}

export interface BallMonitorInfo {
  workArea: { x: number; y: number; width: number; height: number }
  scaleFactor: number
}

export interface WindowSize {
  width: number
  height: number
}

type CoreModule = typeof import('@tauri-apps/api/core')
type EventModule = typeof import('@tauri-apps/api/event')
type WindowModule = typeof import('@tauri-apps/api/window')

let coreModule: Promise<CoreModule> | null = null
let eventModule: Promise<EventModule> | null = null
let windowModule: Promise<WindowModule> | null = null

function loadCore(): Promise<CoreModule> {
  coreModule ??= import('@tauri-apps/api/core')
  return coreModule
}

function loadEvent(): Promise<EventModule> {
  eventModule ??= import('@tauri-apps/api/event')
  return eventModule
}

function loadWindow(): Promise<WindowModule> {
  windowModule ??= import('@tauri-apps/api/window')
  return windowModule
}

/** True only inside the Tauri webview; false in browsers, Playwright and jsdom. */
export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  const candidate = window as Window & { __TAURI_INTERNALS__?: unknown; __TAURI__?: unknown }
  return '__TAURI_INTERNALS__' in candidate || '__TAURI__' in candidate
}

// Commands

export async function invokeSetBallVisible(visible: boolean): Promise<void> {
  const { invoke } = await loadCore()
  await invoke('set_ball_visible', { visible })
}

export async function getBallVisibilityEnabled(): Promise<boolean> {
  const { invoke } = await loadCore()
  const enabled = await invoke<boolean>('is_ball_visibility_enabled')
  return enabled === true
}

// Events emitted by the main window to the ball window

export async function emitBallState(state: BallState): Promise<void> {
  const { emitTo } = await loadEvent()
  await emitTo('ball', 'ball-state', state)
}

export async function emitBallNotice(text: string): Promise<void> {
  const { emitTo } = await loadEvent()
  await emitTo('ball', 'ball-notice', { text } satisfies BallNotice)
}

// Events emitted by the ball window to the main window

export async function emitBallRequestState(): Promise<void> {
  const { emitTo } = await loadEvent()
  await emitTo('main', 'ball-request-state')
}

export async function emitBallPause(taskId: string | null): Promise<void> {
  const { emitTo } = await loadEvent()
  await emitTo('main', 'ball-pause', { taskId } satisfies BallPausePayload)
}

export async function emitBallResume(taskId: string | null): Promise<void> {
  const { emitTo } = await loadEvent()
  await emitTo('main', 'ball-resume', { taskId } satisfies BallResumePayload)
}

// Main window listeners

export async function listenMainWindowVisibility(
  handler: (visible: boolean) => void,
): Promise<Unlisten> {
  const { listen } = await loadEvent()
  return listen<boolean>('main-window-visibility', (event) => {
    handler(event.payload === true)
  })
}

export async function listenBallVisibilityPreference(
  handler: (enabled: boolean) => void,
): Promise<Unlisten> {
  const { listen } = await loadEvent()
  return listen<boolean>('ball-visibility-preference', (event) => {
    handler(event.payload === true)
  })
}

export async function listenBallRequestState(handler: () => void): Promise<Unlisten> {
  const { listen } = await loadEvent()
  return listen('ball-request-state', () => {
    handler()
  })
}

export async function listenBallPause(
  handler: (payload: BallPausePayload | null) => void,
): Promise<Unlisten> {
  const { listen } = await loadEvent()
  return listen<BallPausePayload | null>('ball-pause', (event) => {
    handler(event.payload ?? null)
  })
}

export async function listenBallResume(
  handler: (payload: BallResumePayload | null) => void,
): Promise<Unlisten> {
  const { listen } = await loadEvent()
  return listen<BallResumePayload | null>('ball-resume', (event) => {
    handler(event.payload ?? null)
  })
}

// Ball window listeners

export async function listenBallState(handler: (state: BallState) => void): Promise<Unlisten> {
  const { listen } = await loadEvent()
  return listen<BallState>('ball-state', (event) => {
    handler(event.payload)
  })
}

export async function listenBallNotice(
  handler: (notice: BallNotice | string) => void,
): Promise<Unlisten> {
  const { listen } = await loadEvent()
  return listen<BallNotice | string>('ball-notice', (event) => {
    handler(event.payload)
  })
}

// Main window state and events

export async function getMainWindowState(): Promise<TauriWindowFlags> {
  const { getCurrentWindow } = await loadWindow()
  const current = getCurrentWindow()
  const [visible, focused, minimized] = await Promise.all([
    current.isVisible(),
    current.isFocused(),
    current.isMinimized(),
  ])
  return { visible, focused, minimized }
}

export async function onMainWindowFocusChanged(
  handler: (focused: boolean) => void,
): Promise<Unlisten> {
  const { getCurrentWindow } = await loadWindow()
  return getCurrentWindow().onFocusChanged((event) => {
    handler(event.payload === true)
  })
}

export async function onMainWindowResized(handler: () => void): Promise<Unlisten> {
  const { getCurrentWindow } = await loadWindow()
  return getCurrentWindow().onResized(() => {
    handler()
  })
}

// Ball window state, geometry and events

export async function getBallWindowGeometry(): Promise<BallWindowGeometry> {
  const { getCurrentWindow } = await loadWindow()
  const current = getCurrentWindow()
  const [position, scaleFactor] = await Promise.all([
    current.outerPosition(),
    current.scaleFactor(),
  ])
  return {
    position: { x: position.x, y: position.y },
    scaleFactor,
  }
}

export async function getBallMonitors(): Promise<BallMonitorInfo[]> {
  const { availableMonitors } = await loadWindow()
  const monitors = await availableMonitors()
  return monitors.map((monitor) => {
    const workArea = monitor.workArea ?? { position: monitor.position, size: monitor.size }
    return {
      workArea: {
        x: workArea.position.x,
        y: workArea.position.y,
        width: workArea.size.width,
        height: workArea.size.height,
      },
      scaleFactor: monitor.scaleFactor,
    }
  })
}

export async function setBallWindowBounds(
  physicalPosition: PhysicalPoint,
  physicalSize: WindowSize,
): Promise<void> {
  const { getCurrentWindow, PhysicalPosition, PhysicalSize } = await loadWindow()
  const current = getCurrentWindow()
  await current.setSize(new PhysicalSize(physicalSize.width, physicalSize.height))
  await current.setPosition(new PhysicalPosition(physicalPosition.x, physicalPosition.y))
}

export async function startBallWindowDrag(): Promise<void> {
  const { getCurrentWindow } = await loadWindow()
  await getCurrentWindow().startDragging()
}

export async function onBallWindowMoved(
  handler: (position: PhysicalPoint) => void,
): Promise<Unlisten> {
  const { getCurrentWindow } = await loadWindow()
  return getCurrentWindow().onMoved((event) => {
    handler({ x: event.payload.x, y: event.payload.y })
  })
}

export async function onBallWindowFocusChanged(
  handler: (focused: boolean) => void,
): Promise<Unlisten> {
  const { getCurrentWindow } = await loadWindow()
  return getCurrentWindow().onFocusChanged((event) => {
    handler(event.payload === true)
  })
}

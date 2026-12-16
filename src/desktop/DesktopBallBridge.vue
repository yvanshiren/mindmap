<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

import {
  BALL_FALLBACK_TITLE,
  buildBallState,
  buildPausedBallState,
  isResumableTaskStatus,
  normalizeTaskTitle,
  type BallPausePayload,
  type BallResumePayload,
  type BallState,
} from '@/desktop/ballState'
import {
  emitBallNotice,
  emitBallState,
  getBallVisibilityEnabled,
  getMainWindowState,
  invokeSetBallVisible,
  listenBallPause,
  listenBallRequestState,
  listenBallResume,
  listenBallVisibilityPreference,
  listenMainWindowVisibility,
  onMainWindowFocusChanged,
  onMainWindowResized,
  type Unlisten,
} from '@/desktop/tauri'
import { shouldShowBall } from '@/desktop/visibility'
import { getTaskBallInfo, getTaskTitle } from '@/services/tasks'
import { getActiveSession } from '@/services/workSessions'
import { useAuthStore } from '@/stores/auth'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import type { WorkSession } from '@/types/domain'

const POLL_INTERVAL_MS = 60_000
const REFRESH_MIN_INTERVAL_MS = 1000
const POLL_MIN_INTERVAL_MS = 5000

interface TrackedPausedTask {
  taskId: string
  taskTitle: string
  startedAt: string | null
  endedAt: string | null
  elapsedMs: number
  serverOffsetMs: number
  mapId: string | null
}

const auth = useAuthStore()
const session = useSessionStore()
const tasks = useTasksStore()

let disposed = false
let started = false
let startupComplete = false
let startupPromise: Promise<void> = Promise.resolve()
let unlisteners: Unlisten[] = []
let pollTimer: ReturnType<typeof setInterval> | null = null

let refreshInFlight: Promise<void> | null = null
let lastRefreshAt = 0
let titleRefreshPending = false

let stateSyncInFlight: Promise<void> | null = null
let stateSyncAgain = false
let forceEmitPending = false

let mainVisible = true
let mainFocused = true
let mainMinimized = false
let flagsQuerySeq = 0

let manualHidden = false
let preferenceSeq = 0
let lastBallVisible = false
let lastBallState: BallState | null = null
let lastEmittedKey = ''
let visibilityRunning = false
let visibilityDesired: boolean | null = null
let visibilityForceSync = false

let trackedPaused: TrackedPausedTask | null = null
let consumedPausedKey: string | null = null
let actionInFlight: 'pause' | 'resume' | null = null
const pausedTaskId = ref<string | null>(null)

const titleCache = new Map<string, string>()

function setTrackedPaused(next: TrackedPausedTask | null): void {
  trackedPaused = next
  pausedTaskId.value = next?.taskId ?? null
}

function clearTrackedPaused(): void {
  if (!trackedPaused) {
    return
  }
  setTrackedPaused(null)
}

function sessionElapsedMs(ended: WorkSession): number {
  const started = Date.parse(ended.startedAt)
  const endedAt = ended.endedAt ? Date.parse(ended.endedAt) : Number.NaN
  if (!Number.isFinite(started) || !Number.isFinite(endedAt)) {
    return 0
  }
  return Math.max(0, endedAt - started)
}

function pausedSessionKey(ended: WorkSession): string {
  return `${ended.id}|${ended.taskId}|${ended.startedAt}|${ended.endedAt ?? ''}`
}

function localTaskTitle(taskId: string): string | null {
  const treeTitle = tasks.taskById(taskId)?.title
  if (typeof treeTitle === 'string' && treeTitle.trim()) {
    return treeTitle.trim()
  }
  const activeTask = session.activeTask
  if (activeTask && activeTask.id === taskId) {
    const title = activeTask.title
    if (typeof title === 'string' && title.trim()) {
      return title.trim()
    }
  }
  return null
}

function knownTaskTitle(taskId: string): string | null {
  return localTaskTitle(taskId) ?? titleCache.get(taskId) ?? null
}

async function resolveTaskTitle(taskId: string): Promise<string | null> {
  const local = localTaskTitle(taskId)
  if (local) {
    titleCache.set(taskId, local)
    return local
  }

  const cached = titleCache.get(taskId)
  if (cached) {
    return cached
  }

  try {
    const fetched = await getTaskTitle(taskId)
    const title = typeof fetched === 'string' ? fetched.trim() : ''
    if (title) {
      titleCache.set(taskId, title)
      return title
    }
  } catch {
    // Fall back to the generic title in buildBallState.
  }
  return null
}

function sameSession(a: WorkSession | null, b: WorkSession | null): boolean {
  if (!a || !b) {
    return a === b
  }
  return a.id === b.id && a.taskId === b.taskId && a.startedAt === b.startedAt
}

function sameWorkSession(a: WorkSession | null, b: WorkSession | null): boolean {
  if (!a || !b) {
    return a === b
  }
  return (
    a.id === b.id &&
    a.taskId === b.taskId &&
    a.startedAt === b.startedAt &&
    a.endedAt === b.endedAt &&
    a.note === b.note &&
    a.createdAt === b.createdAt
  )
}

function validateTrackedPausedLocally(): boolean {
  const paused = trackedPaused
  if (!paused) {
    return false
  }
  if (session.activeSession) {
    clearTrackedPaused()
    return true
  }

  const task = tasks.taskById(paused.taskId)
  if (task) {
    if (!isResumableTaskStatus(task.status)) {
      clearTrackedPaused()
      return true
    }
    const title = normalizeTaskTitle(task.title)
    if (title !== paused.taskTitle || task.mapId !== paused.mapId) {
      setTrackedPaused({ ...paused, taskTitle: title, mapId: task.mapId })
      return true
    }
    return false
  }

  // Only infer deletion when we know the task belongs to the loaded map.
  if (paused.mapId && tasks.tree && tasks.currentMapId === paused.mapId) {
    clearTrackedPaused()
    return true
  }
  return false
}

async function refreshPausedTitle(taskId: string): Promise<void> {
  const title = await resolveTaskTitle(taskId)
  if (disposed || !title || trackedPaused?.taskId !== taskId) {
    return
  }
  if (trackedPaused.taskTitle !== normalizeTaskTitle(title)) {
    setTrackedPaused({ ...trackedPaused, taskTitle: normalizeTaskTitle(title) })
    await requestStateSync()
  }
}

function trackPausedFromEnded(
  taskId: string,
  ended: WorkSession,
  title: string | null,
  mapId?: string | null,
): void {
  const task = tasks.taskById(taskId)
  const candidates = [
    title,
    trackedPaused?.taskId === taskId ? trackedPaused.taskTitle : null,
    knownTaskTitle(taskId),
  ]
  const realTitle = candidates.find(
    (candidate) =>
      typeof candidate === 'string' &&
      candidate.trim() &&
      normalizeTaskTitle(candidate) !== BALL_FALLBACK_TITLE,
  )
  const resolvedTitle = realTitle ?? candidates.find((candidate) => typeof candidate === 'string')
  setTrackedPaused({
    taskId,
    taskTitle: normalizeTaskTitle(resolvedTitle),
    startedAt: ended.startedAt,
    endedAt: ended.endedAt,
    elapsedMs: sessionElapsedMs(ended),
    serverOffsetMs: session.serverOffsetMs,
    mapId: mapId ?? task?.mapId ?? null,
  })
  consumedPausedKey = pausedSessionKey(ended)
}

function adoptStorePausedIfNeeded(): boolean {
  if (session.activeSession || session.loading) {
    return false
  }
  const ended = session.lastEndedSession
  if (!ended || !ended.taskId) {
    return false
  }
  const key = pausedSessionKey(ended)
  if (key === consumedPausedKey) {
    return false
  }
  consumedPausedKey = key
  const localTask = tasks.taskById(ended.taskId)
  const title = knownTaskTitle(ended.taskId)
  const paused: TrackedPausedTask = {
    taskId: ended.taskId,
    taskTitle: normalizeTaskTitle(title),
    startedAt: ended.startedAt,
    endedAt: ended.endedAt,
    elapsedMs: sessionElapsedMs(ended),
    serverOffsetMs: session.serverOffsetMs,
    mapId: localTask?.mapId ?? null,
  }
  setTrackedPaused(paused)
  if (!title) {
    void refreshPausedTitle(ended.taskId)
  }
  return true
}

async function validatePausedOnServer(paused: TrackedPausedTask): Promise<void> {
  try {
    const info = await getTaskBallInfo(paused.taskId)
    if (disposed || trackedPaused?.taskId !== paused.taskId) {
      return
    }
    if (!info || !isResumableTaskStatus(info.status)) {
      clearTrackedPaused()
      return
    }
    const title = normalizeTaskTitle(info.title)
    if (title !== trackedPaused.taskTitle || info.mapId !== trackedPaused.mapId) {
      setTrackedPaused({ ...trackedPaused, taskTitle: title, mapId: info.mapId })
    }
  } catch {
    // Network failures keep the paused state; the next refresh retries.
  }
}

function currentBallModeForVisibility(): { active: boolean; paused: boolean } {
  if (
    (session.loading || actionInFlight === 'pause' || actionInFlight === 'resume') &&
    lastBallState
  ) {
    return {
      active: lastBallState.mode === 'active',
      paused: lastBallState.mode === 'paused',
    }
  }
  if (session.activeSession) {
    return { active: true, paused: false }
  }
  return { active: false, paused: trackedPaused !== null }
}

function ensureVisibilityLoop(): void {
  if (disposed || visibilityRunning) {
    return
  }
  visibilityRunning = true
  void (async () => {
    try {
      while (!disposed) {
        const target = visibilityDesired
        if (target === null) {
          break
        }
        const force = visibilityForceSync
        if (target === lastBallVisible && !force) {
          break
        }
        visibilityDesired = null
        visibilityForceSync = false
        try {
          await invokeSetBallVisible(target)
          lastBallVisible = target
        } catch {
          break
        }
      }
    } finally {
      visibilityRunning = false
      if (
        !disposed &&
        visibilityDesired !== null &&
        (visibilityDesired !== lastBallVisible || visibilityForceSync)
      ) {
        ensureVisibilityLoop()
      }
    }
  })()
}

function applyBallVisibility(): void {
  if (disposed) {
    return
  }
  const { active, paused } = currentBallModeForVisibility()
  visibilityDesired = shouldShowBall({
    active,
    paused,
    manualHidden,
    mainVisible,
    mainFocused,
    mainMinimized,
  })
  ensureVisibilityLoop()
}

function applyBallVisibilityPreference(enabled: boolean): void {
  const nextHidden = !enabled
  if (manualHidden === nextHidden) {
    return
  }
  manualHidden = nextHidden
  // The Rust tray toggle may have hidden or allowed the ball independently of
  // the last visibility request sent by this bridge, so force a fresh sync.
  visibilityForceSync = true
  applyBallVisibility()
}

async function refreshBallVisibilityPreference(): Promise<void> {
  const seq = ++preferenceSeq
  try {
    const enabled = await getBallVisibilityEnabled()
    if (disposed || seq !== preferenceSeq) {
      return
    }
    applyBallVisibilityPreference(enabled)
  } catch {
    // Keep automatic visibility when the preference cannot be read.
  }
}

function handleBallVisibilityPreference(enabled: boolean): void {
  if (disposed) {
    return
  }
  preferenceSeq += 1
  applyBallVisibilityPreference(enabled)
}

async function computeAndPublishState(): Promise<void> {
  if (disposed || session.loading) {
    return
  }

  const snapshot = session.activeSession
  let title: string | null = null

  if (snapshot) {
    if (trackedPaused) {
      clearTrackedPaused()
    }
    if (titleRefreshPending) {
      titleCache.delete(snapshot.taskId)
      titleRefreshPending = false
    }
    title = await resolveTaskTitle(snapshot.taskId)
    if (disposed) {
      return
    }
    if (!sameSession(snapshot, session.activeSession) || session.loading) {
      stateSyncAgain = true
      return
    }
  } else {
    titleRefreshPending = false
    if (!actionInFlight) {
      adoptStorePausedIfNeeded()
    }
    if (actionInFlight === 'pause' && !trackedPaused) {
      // Pause is still settling; keep the active card/ball until it resolves.
      return
    }
    validateTrackedPausedLocally()
  }

  let nextState: BallState
  if (snapshot) {
    nextState = buildBallState({
      session: snapshot,
      title,
      serverOffsetMs: session.serverOffsetMs,
    })
  } else if (trackedPaused) {
    const paused = trackedPaused
    const localTitle = localTaskTitle(paused.taskId)
    const pausedTitle = localTitle ?? paused.taskTitle
    if (pausedTitle !== paused.taskTitle) {
      setTrackedPaused({ ...paused, taskTitle: pausedTitle })
    }
    nextState = buildPausedBallState({
      taskId: paused.taskId,
      title: pausedTitle,
      startedAt: paused.startedAt,
      endedAt: paused.endedAt,
      elapsedMs: paused.elapsedMs,
      serverOffsetMs: paused.serverOffsetMs,
    })
  } else {
    nextState = buildBallState({
      session: null,
      title: null,
      serverOffsetMs: session.serverOffsetMs,
    })
  }
  lastBallState = nextState

  const key = JSON.stringify(nextState)
  const shouldEmit = forceEmitPending || key !== lastEmittedKey
  forceEmitPending = false
  if (shouldEmit) {
    try {
      await emitBallState(nextState)
      lastEmittedKey = key
    } catch {
      lastEmittedKey = ''
    }
  }

  applyBallVisibility()
}

function requestStateSync(forceEmit = false): Promise<void> {
  if (disposed) {
    return Promise.resolve()
  }
  if (forceEmit) {
    forceEmitPending = true
  }
  if (stateSyncInFlight) {
    stateSyncAgain = true
    return stateSyncInFlight
  }

  const run = (async () => {
    try {
      do {
        stateSyncAgain = false
        await computeAndPublishState()
      } while (stateSyncAgain && !disposed)
    } finally {
      stateSyncInFlight = null
    }
  })()
  stateSyncInFlight = run
  return run
}

async function refreshActiveSession(
  options: { minIntervalMs?: number; invalidateTitle?: boolean } = {},
): Promise<void> {
  if (disposed) {
    return
  }
  if (!auth.session) {
    clearTrackedPaused()
    await requestStateSync()
    return
  }
  if (session.loading) {
    return
  }
  if (refreshInFlight) {
    await refreshInFlight
    return
  }

  const now = Date.now()
  const minInterval = options.minIntervalMs ?? REFRESH_MIN_INTERVAL_MS
  if (now - lastRefreshAt < minInterval) {
    await requestStateSync()
    return
  }

  lastRefreshAt = now
  if (options.invalidateTitle !== false) {
    titleRefreshPending = true
  }

  const run = (async () => {
    try {
      if (!session.activeSession) {
        // The store starts idle: let the store action perform the single query
        // (assigning null again does not trigger reactive consumers).
        await session.refreshActive()
      } else {
        // Read without mutating the store first. Replacing activeSession (and
        // re-marking the task) on every focus/ball refresh re-renders the main
        // workspace detail even when the active session did not change.
        const fetched = await getActiveSession()
        if (disposed || session.loading) {
          return
        }
        if (!sameWorkSession(fetched, session.activeSession)) {
          await session.refreshActive()
        }
      }
      if (disposed || session.loading) {
        return
      }
      if (session.activeSession) {
        if (trackedPaused) {
          clearTrackedPaused()
        }
      } else {
        adoptStorePausedIfNeeded()
        validateTrackedPausedLocally()
        if (trackedPaused) {
          await validatePausedOnServer(trackedPaused)
        }
      }
    } catch {
      // Keep the previous active session; the next poll retries.
    } finally {
      await requestStateSync()
    }
  })()
  refreshInFlight = run
  try {
    await run
  } finally {
    refreshInFlight = null
  }
}

async function queryWindowFlags(): Promise<void> {
  const seq = ++flagsQuerySeq
  try {
    const flags = await getMainWindowState()
    if (disposed || seq !== flagsQuerySeq) {
      return
    }
    mainVisible = flags.visible
    mainFocused = flags.focused
    mainMinimized = flags.minimized
  } catch {
    if (disposed || seq !== flagsQuerySeq) {
      return
    }
  }
  applyBallVisibility()
}

function handleFocusChanged(focused: boolean): void {
  if (disposed) {
    return
  }
  flagsQuerySeq += 1
  mainFocused = focused
  if (focused) {
    mainVisible = true
    mainMinimized = false
    applyBallVisibility()
    if (started && startupComplete) {
      void refreshActiveSession({ invalidateTitle: true })
    }
    return
  }
  applyBallVisibility()
  void queryWindowFlags()
}

function handleMainVisibility(visible: boolean): void {
  if (disposed) {
    return
  }
  flagsQuerySeq += 1
  if (visible) {
    mainVisible = true
    mainFocused = true
    mainMinimized = false
  } else {
    mainVisible = false
    mainFocused = false
  }
  applyBallVisibility()
  if (started && startupComplete) {
    void refreshActiveSession({ invalidateTitle: true })
  }
}

async function sendBallNotice(text: string): Promise<void> {
  try {
    await emitBallNotice(text)
  } catch {
    // The ball may be hidden already; nothing else to do.
  }
}

function pauseTaskIdFromPayload(payload: BallPausePayload | null): string | null {
  if (payload && typeof payload.taskId === 'string' && payload.taskId.trim()) {
    return payload.taskId
  }
  return session.activeSession?.taskId ?? null
}

function resumeTaskIdFromPayload(payload: BallResumePayload | null): string | null {
  if (payload && typeof payload.taskId === 'string' && payload.taskId.trim()) {
    return payload.taskId
  }
  return trackedPaused?.taskId ?? null
}

async function handleBallRequestState(): Promise<void> {
  await startupPromise
  if (disposed) {
    return
  }
  if (session.loading) {
    if (lastBallState) {
      try {
        await emitBallState(lastBallState)
      } catch {
        // The ball will retry its handshake.
      }
    }
    return
  }
  await refreshActiveSession({ invalidateTitle: true })
  if (disposed) {
    return
  }
  await requestStateSync(true)
}

async function handleBallPause(payload: BallPausePayload | null): Promise<void> {
  await startupPromise
  if (disposed) {
    return
  }
  if (!auth.session) {
    await sendBallNotice('登录已失效，请重新登录')
    await requestStateSync(true)
    return
  }
  if (refreshInFlight) {
    await refreshInFlight
    if (disposed) {
      return
    }
  }
  if (session.loading) {
    await sendBallNotice('正在处理中，请稍后重试')
    return
  }
  if (!session.activeSession && trackedPaused) {
    await requestStateSync(true)
    return
  }

  const expectedTaskId = pauseTaskIdFromPayload(payload)
  if (!expectedTaskId) {
    await requestStateSync(true)
    return
  }

  const beforeSession = session.activeSession
  const beforeTitle =
    (beforeSession && beforeSession.taskId === expectedTaskId
      ? lastBallState?.mode === 'active' && lastBallState.taskId === expectedTaskId
        ? lastBallState.taskTitle
        : null
      : null) ?? knownTaskTitle(expectedTaskId)
  const beforeMapId = tasks.taskById(expectedTaskId)?.mapId ?? null

  actionInFlight = 'pause'
  let result
  try {
    result = await session.pause(expectedTaskId)
  } finally {
    actionInFlight = null
  }
  if (disposed) {
    return
  }

  if (result.ok) {
    const ended = result.session ?? session.lastEndedSession
    if (ended && ended.taskId) {
      trackPausedFromEnded(ended.taskId, ended, beforeTitle, beforeMapId)
    } else {
      clearTrackedPaused()
    }
    await requestStateSync()
    applyBallVisibility()
    return
  }

  await sendBallNotice(result.error ?? '暂停失败，请稍后重试')
  // The pause may have failed because another device changed or ended the
  // active session; refresh so the ball does not keep showing stale state.
  await refreshActiveSession({ minIntervalMs: 0, invalidateTitle: true })
  applyBallVisibility()
}

async function handleBallResume(payload: BallResumePayload | null): Promise<void> {
  await startupPromise
  if (disposed) {
    return
  }
  if (!auth.session) {
    await sendBallNotice('登录已失效，请重新登录')
    await requestStateSync(true)
    return
  }
  if (refreshInFlight) {
    await refreshInFlight
    if (disposed) {
      return
    }
  }
  if (session.loading) {
    await sendBallNotice('正在处理中，请稍后重试')
    return
  }

  const expectedTaskId = resumeTaskIdFromPayload(payload)
  if (!expectedTaskId) {
    await requestStateSync(true)
    return
  }

  if (session.activeSession) {
    // An active session always wins over a lingering paused state.
    if (trackedPaused) {
      clearTrackedPaused()
    }
    await requestStateSync(true)
    applyBallVisibility()
    return
  }

  if (!trackedPaused || trackedPaused.taskId !== expectedTaskId) {
    await requestStateSync(true)
    applyBallVisibility()
    return
  }

  validateTrackedPausedLocally()
  if (!trackedPaused) {
    await requestStateSync(true)
    applyBallVisibility()
    return
  }

  const paused = trackedPaused
  const title =
    paused.taskTitle && paused.taskTitle !== BALL_FALLBACK_TITLE
      ? paused.taskTitle
      : await resolveTaskTitle(expectedTaskId)
  if (disposed) {
    return
  }
  if (!trackedPaused || trackedPaused.taskId !== expectedTaskId) {
    await requestStateSync(true)
    return
  }

  actionInFlight = 'resume'
  let result
  try {
    result = await session.start({ id: expectedTaskId, title })
  } finally {
    actionInFlight = null
  }
  if (disposed) {
    return
  }

  if (result.ok) {
    clearTrackedPaused()
    await requestStateSync()
    applyBallVisibility()
    return
  }

  await sendBallNotice(result.error ?? '开始失败，请稍后重试')
  await refreshActiveSession({ minIntervalMs: 0, invalidateTitle: true })
  applyBallVisibility()
}

async function reconcileStoreState(): Promise<void> {
  if (disposed || session.loading) {
    return
  }
  if (session.activeSession) {
    if (trackedPaused) {
      clearTrackedPaused()
    }
  } else {
    adoptStorePausedIfNeeded()
    validateTrackedPausedLocally()
  }
  await requestStateSync()
}

async function setupMainListeners(): Promise<void> {
  const register = async (pending: Promise<Unlisten>): Promise<void> => {
    try {
      const unlisten = await pending
      if (disposed) {
        unlisten()
        return
      }
      unlisteners.push(unlisten)
    } catch {
      // A missing listener degrades bridge responsiveness but keeps the app usable.
    }
  }

  await Promise.all([
    register(
      listenMainWindowVisibility((visible) => {
        handleMainVisibility(visible)
      }),
    ),
    register(
      listenBallVisibilityPreference((enabled) => {
        handleBallVisibilityPreference(enabled)
      }),
    ),
    register(
      listenBallRequestState(() => {
        void handleBallRequestState()
      }),
    ),
    register(
      listenBallPause((payload) => {
        void handleBallPause(payload)
      }),
    ),
    register(
      listenBallResume((payload) => {
        void handleBallResume(payload)
      }),
    ),
    register(
      onMainWindowFocusChanged((focused) => {
        handleFocusChanged(focused)
      }),
    ),
    register(
      onMainWindowResized(() => {
        void queryWindowFlags()
      }),
    ),
  ])
}

function handleDocumentVisibilityChange(): void {
  if (disposed || !started || !startupComplete) {
    return
  }
  if (document.visibilityState === 'visible') {
    void refreshActiveSession({ invalidateTitle: true })
  }
}

function startPolling(): void {
  if (pollTimer) {
    return
  }
  pollTimer = setInterval(() => {
    if (disposed || !auth.session || session.loading) {
      return
    }
    // Polling keeps the ball accurate across devices while the main window is
    // hidden or minimized. The in-flight guard and minimum interval prevent
    // overlapping or duplicate requests with focus/visibility refreshes.
    void refreshActiveSession({ minIntervalMs: POLL_MIN_INTERVAL_MS, invalidateTitle: true })
  }, POLL_INTERVAL_MS)
}

function start(): void {
  started = true
  startupPromise = (async () => {
    try {
      await setupMainListeners()
      if (disposed) {
        return
      }
      await refreshBallVisibilityPreference()
      if (disposed) {
        return
      }
      await auth.init()
      if (disposed) {
        return
      }
      await queryWindowFlags()
      if (disposed) {
        return
      }
      await refreshActiveSession({ minIntervalMs: 0, invalidateTitle: true })
      if (disposed) {
        return
      }
      startPolling()
      startupComplete = true
    } catch {
      // Keep the bridge alive even if startup steps fail.
      startupComplete = true
    }
  })()
}

watch(
  () => {
    const activeSession = session.activeSession
    const ended = session.lastEndedSession
    const pausedId = pausedTaskId.value
    const pausedTask = pausedId ? tasks.taskById(pausedId) : null
    return [
      activeSession?.id ?? null,
      activeSession?.taskId ?? null,
      activeSession?.startedAt ?? null,
      session.loading,
      activeSession ? localTaskTitle(activeSession.taskId) : null,
      ended ? pausedSessionKey(ended) : null,
      pausedId,
      pausedTask?.status ?? null,
      pausedTask?.title ?? null,
      pausedTask ? 1 : 0,
      tasks.currentMapId,
      tasks.tree ? 1 : 0,
    ] as const
  },
  () => {
    if (!started || disposed) {
      return
    }
    if (session.loading || refreshInFlight) {
      return
    }
    void reconcileStoreState()
  },
)

watch(
  () => auth.session?.user?.id ?? null,
  (userId, previousUserId) => {
    if (userId === previousUserId) {
      return
    }
    titleCache.clear()
    consumedPausedKey = null
    clearTrackedPaused()
    if (!started || !startupComplete || disposed) {
      return
    }
    if (userId) {
      void refreshActiveSession({ minIntervalMs: 0, invalidateTitle: true })
    } else {
      void requestStateSync()
    }
  },
)

onMounted(() => {
  document.addEventListener('visibilitychange', handleDocumentVisibilityChange)
  start()
})

onBeforeUnmount(() => {
  disposed = true
  document.removeEventListener('visibilitychange', handleDocumentVisibilityChange)
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  for (const unlisten of unlisteners) {
    try {
      unlisten()
    } catch {
      // Ignore listener cleanup failures during teardown.
    }
  }
  unlisteners = []
})
</script>

<template>
  <span v-if="false" class="desktop-ball-bridge" aria-hidden="true"></span>
</template>

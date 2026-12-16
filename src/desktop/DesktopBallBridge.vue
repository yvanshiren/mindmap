<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'

import { buildBallState, type BallPausePayload, type BallState } from '@/desktop/ballState'
import {
  emitBallNotice,
  emitBallState,
  getMainWindowState,
  invokeSetBallVisible,
  listenBallPause,
  listenBallRequestState,
  listenMainWindowVisibility,
  onMainWindowFocusChanged,
  onMainWindowResized,
  type Unlisten,
} from '@/desktop/tauri'
import { shouldShowBall } from '@/desktop/visibility'
import { getTaskTitle } from '@/services/tasks'
import { getActiveSession } from '@/services/workSessions'
import { useAuthStore } from '@/stores/auth'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import type { WorkSession } from '@/types/domain'

const POLL_INTERVAL_MS = 60_000
const REFRESH_MIN_INTERVAL_MS = 1000
const POLL_MIN_INTERVAL_MS = 5000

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

let lastBallVisible = false
let lastBallState: BallState | null = null
let lastEmittedKey = ''
let visibilityRunning = false
let visibilityDesired: boolean | null = null

const titleCache = new Map<string, string>()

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

function currentActiveForVisibility(): boolean {
  if (session.loading && lastBallState) {
    return lastBallState.active
  }
  return session.activeSession !== null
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
        if (target === null || target === lastBallVisible) {
          break
        }
        visibilityDesired = null
        try {
          await invokeSetBallVisible(target)
          lastBallVisible = target
        } catch {
          break
        }
      }
    } finally {
      visibilityRunning = false
      if (!disposed && visibilityDesired !== null && visibilityDesired !== lastBallVisible) {
        ensureVisibilityLoop()
      }
    }
  })()
}

function applyBallVisibility(): void {
  if (disposed) {
    return
  }
  visibilityDesired = shouldShowBall({
    active: currentActiveForVisibility(),
    mainVisible,
    mainFocused,
    mainMinimized,
  })
  ensureVisibilityLoop()
}

async function computeAndPublishState(): Promise<void> {
  if (disposed || session.loading) {
    return
  }

  const snapshot = session.activeSession
  let title: string | null = null

  if (snapshot) {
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
  }

  const nextState = buildBallState({
    session: snapshot,
    title,
    serverOffsetMs: session.serverOffsetMs,
  })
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

  const expectedTaskId = pauseTaskIdFromPayload(payload)
  if (!expectedTaskId) {
    await requestStateSync(true)
    return
  }

  const result = await session.pause(expectedTaskId)
  if (disposed) {
    return
  }

  if (result.ok) {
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
    return [
      activeSession?.id ?? null,
      activeSession?.taskId ?? null,
      activeSession?.startedAt ?? null,
      session.loading,
      activeSession ? localTaskTitle(activeSession.taskId) : null,
    ] as const
  },
  () => {
    if (!started || disposed) {
      return
    }
    if (session.loading || refreshInFlight) {
      return
    }
    void requestStateSync()
  },
)

watch(
  () => auth.session?.user?.id ?? null,
  (userId, previousUserId) => {
    if (userId === previousUserId) {
      return
    }
    titleCache.clear()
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

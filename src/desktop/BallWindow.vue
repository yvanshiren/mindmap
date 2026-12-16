<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import {
  DRAG_THRESHOLD_PX,
  hasExceededDragThreshold,
  readStoredBallPosition,
  resolveCollapsedBounds,
  resolveExpandedBounds,
  writeStoredBallPosition,
  type BallMonitor,
  type Point,
} from '@/desktop/ballGeometry'
import {
  ballStatesEqual,
  elapsedMsAtState,
  formatBallTooltip,
  normalizeBallState,
  normalizeTaskTitle,
  type BallState,
} from '@/desktop/ballState'
import {
  BALL_CARD_ENTER_MS,
  BALL_CARD_HIDDEN_SCALE,
  BALL_CARD_LEAVE_MS,
  BALL_CARD_LEAVE_SETTLE_MS,
  resolveCardTransformOrigin,
  waitForNextPaint,
} from '@/desktop/ballTransition'
import {
  emitBallPause,
  emitBallRequestState,
  emitBallResume,
  getBallMonitors,
  getBallWindowGeometry,
  listenBallNotice,
  listenBallState,
  onBallWindowFocusChanged,
  onBallWindowMoved,
  setBallWindowBounds,
  startBallWindowDrag,
  type BallMonitorInfo,
  type PhysicalPoint,
  type Unlisten,
} from '@/desktop/tauri'
import { formatDuration } from '@/utils/time'

const HANDSHAKE_RETRY_MS = 800
const MAX_HANDSHAKE_RETRIES = 3
const NOTICE_DURATION_MS = 3000

type CardPhase = 'idle' | 'entering' | 'open' | 'closing'

const state = ref<BallState | null>(null)
const phase = ref<CardPhase>('idle')
const actionPending = ref(false)
const notice = ref<string | null>(null)
const frozenElapsedMs = ref<number | null>(null)
/** Collapsed window top-left in physical desktop pixels. */
const anchor = ref<Point>({ x: 0, y: 0 })
/** Expanded card transform-origin in CSS pixels, anchored to the ball center. */
const cardOrigin = ref<Point>({ x: 32, y: 32 })

const cardRef = ref<HTMLElement | null>(null)

let monitors: BallMonitor[] = []
let fallbackScaleFactor = 1

let unmounted = false
let layoutInitialized = false
let opening = false
let collapsing: Promise<void> | null = null
let layoutChain: Promise<void> = Promise.resolve()
let stateEventSeq = 0

let unlisteners: Unlisten[] = []
let layoutInit: Promise<void> = Promise.resolve()
let handshakeTimer: ReturnType<typeof setTimeout> | null = null
let handshakeAttempts = 0
let noticeTimer: ReturnType<typeof setTimeout> | null = null
let cancelLeaveWait: (() => void) | null = null

interface DragSession {
  pointerId: number
  startX: number
  startY: number
  dragged: boolean
}

let dragSession: DragSession | null = null

const mode = computed(() => state.value?.mode ?? 'idle')
const present = computed(() => mode.value !== 'idle')
const isPaused = computed(() => mode.value === 'paused')
const tooltipText = computed(() =>
  formatBallTooltip(state.value?.taskTitle, isPaused.value ? 'paused' : 'active'),
)
const displayTitle = computed(() => normalizeTaskTitle(state.value?.taskTitle))
const elapsedText = computed(() => formatDuration(frozenElapsedMs.value ?? 0))
const expanded = computed(() => phase.value !== 'idle')
const cardMounted = computed(() => phase.value !== 'idle')
const cardVisible = computed(() => phase.value === 'open')
const windowStyle = computed(() => ({
  '--card-enter-ms': `${BALL_CARD_ENTER_MS}ms`,
  '--card-leave-ms': `${BALL_CARD_LEAVE_MS}ms`,
  '--card-hidden-scale': String(BALL_CARD_HIDDEN_SCALE),
}))
const cardStyle = computed(() => ({
  transformOrigin: `${cardOrigin.value.x}px ${cardOrigin.value.y}px`,
}))

function enqueueLayout(task: () => Promise<void>): Promise<void> {
  const next = layoutChain.then(task, task)
  layoutChain = next.catch(() => {})
  return next
}

async function refreshMonitors(): Promise<void> {
  try {
    const list = await getBallMonitors()
    if (list.length > 0) {
      monitors = list as BallMonitorInfo[]
    }
  } catch {
    // Keep the cached monitor list.
  }
}

async function initLayout(): Promise<void> {
  try {
    const [geometry, monitorList] = await Promise.all([
      getBallWindowGeometry().catch(() => null),
      getBallMonitors().catch(() => [] as BallMonitorInfo[]),
    ])
    if (unmounted) {
      return
    }
    monitors = monitorList
    fallbackScaleFactor = geometry?.scaleFactor ?? 1

    const restored: Point = readStoredBallPosition() ?? geometry?.position ?? { x: 0, y: 0 }
    const collapsed = resolveCollapsedBounds(restored, monitors, fallbackScaleFactor)
    anchor.value = collapsed.position
    writeStoredBallPosition(collapsed.position)
    await setBallWindowBounds(collapsed.position, collapsed.size)
  } catch {
    // Geometry restoration is best-effort; the ball still works with its current bounds.
  } finally {
    layoutInitialized = true
  }
}

function handleWindowMoved(position: PhysicalPoint): void {
  if (unmounted || expanded.value || !layoutInitialized) {
    return
  }
  const next = { x: position.x, y: position.y }
  anchor.value = next
  writeStoredBallPosition(next)
}

async function syncAnchorFromWindow(): Promise<void> {
  if (unmounted || expanded.value) {
    return
  }
  try {
    const geometry = await getBallWindowGeometry()
    if (unmounted || expanded.value) {
      return
    }
    fallbackScaleFactor = geometry.scaleFactor
    const next = { x: geometry.position.x, y: geometry.position.y }
    anchor.value = next
    writeStoredBallPosition(next)
  } catch {
    // Ignore transient geometry read failures.
  }
}

async function openCard(): Promise<void> {
  if (unmounted || !present.value || phase.value !== 'idle' || opening) {
    return
  }
  opening = true
  try {
    await layoutInit
    if (unmounted || !present.value || phase.value !== 'idle') {
      return
    }
    await refreshMonitors()
    if (unmounted || !present.value || phase.value !== 'idle') {
      return
    }

    const cardBounds = resolveExpandedBounds(anchor.value, monitors, fallbackScaleFactor)
    cardOrigin.value = resolveCardTransformOrigin(anchor.value, monitors, fallbackScaleFactor)
    frozenElapsedMs.value = elapsedMsAtState(state.value!, Date.now())
    notice.value = null
    clearNoticeTimer()
    // Mount the full-size card hidden first. Its fixed 260x150 layout means the
    // transparent window can resize without the card or its text reflowing.
    phase.value = 'entering'

    void enqueueLayout(async () => {
      try {
        await setBallWindowBounds(cardBounds.position, cardBounds.size)
      } catch {
        if (!unmounted && phase.value === 'entering') {
          phase.value = 'idle'
          frozenElapsedMs.value = null
        }
      }
    }).then(async () => {
      if (unmounted || phase.value !== 'entering') {
        return
      }
      // Ensure the resized transparent window and the hidden card have painted
      // before revealing, so the card never flashes clipped or at the old size.
      await waitForNextPaint()
      if (unmounted || phase.value !== 'entering') {
        return
      }
      // Flush the hidden style so adding --visible is guaranteed to transition
      // from the current opacity/scale instead of jumping to the final state.
      void cardRef.value?.offsetWidth
      phase.value = 'open'
    })

    void requestStateFromMain()
  } finally {
    opening = false
  }
}

function waitForLeaveAnimation(ms: number): Promise<void> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const finish = () => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      if (cancelLeaveWait === finish) {
        cancelLeaveWait = null
      }
      resolve()
    }
    cancelLeaveWait = finish
    timer = setTimeout(finish, ms)
  })
}

function cancelLeaveAnimation(): void {
  cancelLeaveWait?.()
}

async function collapseCard(options: { immediate?: boolean } = {}): Promise<void> {
  if (unmounted || phase.value === 'idle') {
    return
  }
  if (collapsing) {
    if (options.immediate) {
      cancelLeaveAnimation()
    }
    return collapsing
  }

  const startPhase = phase.value
  const collapsed = resolveCollapsedBounds(anchor.value, monitors, fallbackScaleFactor)
  const anchorChanged =
    collapsed.position.x !== anchor.value.x || collapsed.position.y !== anchor.value.y
  if (anchorChanged) {
    anchor.value = collapsed.position
    writeStoredBallPosition(collapsed.position)
  }

  notice.value = null
  clearNoticeTimer()
  phase.value = 'closing'

  const shouldWaitForFade = !options.immediate && startPhase === 'open'

  collapsing = (async () => {
    try {
      if (shouldWaitForFade) {
        // Let the card fade/scale out while the window is still full-size so the
        // shrink never clips or reflows visible card content.
        await waitForLeaveAnimation(BALL_CARD_LEAVE_SETTLE_MS)
      }
      if (unmounted) {
        return
      }
      await enqueueLayout(async () => {
        try {
          await setBallWindowBounds(collapsed.position, collapsed.size)
        } catch {
          // The UI still collapses to the ball even if resizing fails.
        }
        if (!unmounted) {
          phase.value = 'idle'
          frozenElapsedMs.value = null
        }
      })
    } finally {
      collapsing = null
    }
  })()
  return collapsing
}

function clearHandshakeTimer(): void {
  if (handshakeTimer) {
    clearTimeout(handshakeTimer)
    handshakeTimer = null
  }
}

function clearNoticeTimer(): void {
  if (noticeTimer) {
    clearTimeout(noticeTimer)
    noticeTimer = null
  }
}

async function sendRequestState(): Promise<void> {
  try {
    await emitBallRequestState()
  } catch {
    // The handshake retry will try again.
  }
}

function scheduleHandshakeRetry(): void {
  if (unmounted || state.value || handshakeAttempts >= MAX_HANDSHAKE_RETRIES) {
    return
  }
  clearHandshakeTimer()
  handshakeAttempts += 1
  handshakeTimer = setTimeout(() => {
    handshakeTimer = null
    if (unmounted || state.value) {
      return
    }
    void sendRequestState()
    scheduleHandshakeRetry()
  }, HANDSHAKE_RETRY_MS)
}

async function requestStateFromMain(): Promise<void> {
  await sendRequestState()
  scheduleHandshakeRetry()
}

async function handleBallState(payload: unknown): Promise<void> {
  if (unmounted) {
    return
  }
  const next = normalizeBallState(payload)
  const previous = state.value
  const seq = ++stateEventSeq
  clearHandshakeTimer()
  handshakeAttempts = MAX_HANDSHAKE_RETRIES
  const nextPresent = next.mode !== 'idle'
  if (nextPresent && collapsing) {
    await collapsing
    if (unmounted || seq !== stateEventSeq) {
      return
    }
  }
  const sessionChanged =
    nextPresent &&
    (!previous ||
      previous.mode !== next.mode ||
      previous.taskId !== next.taskId ||
      previous.startedAt !== next.startedAt ||
      previous.elapsedMs !== next.elapsedMs)
  // Re-emitting an identical refresh must not replace the reactive state object
  // and re-render the open card.
  if (!ballStatesEqual(previous, next)) {
    state.value = next
  }

  if (nextPresent) {
    if (sessionChanged) {
      actionPending.value = false
      if (phase.value === 'entering' || phase.value === 'open') {
        // Active states freeze elapsed when the card opens; paused states use
        // the fixed duration of the just-ended session. Keep the card open
        // across active -> paused so the 开始 button appears immediately.
        frozenElapsedMs.value = elapsedMsAtState(next, Date.now())
      }
    }
    return
  }

  actionPending.value = false
  notice.value = null
  clearNoticeTimer()
  if (expanded.value) {
    await collapseCard({ immediate: true })
  } else {
    frozenElapsedMs.value = null
  }
}

function showNotice(text: string): void {
  if (unmounted || (phase.value !== 'open' && phase.value !== 'entering')) {
    return
  }
  notice.value = text
  clearNoticeTimer()
  noticeTimer = setTimeout(() => {
    noticeTimer = null
    notice.value = null
  }, NOTICE_DURATION_MS)
}

function handleBallNotice(payload: unknown): void {
  if (unmounted) {
    return
  }
  const text =
    typeof payload === 'string'
      ? payload
      : payload &&
          typeof payload === 'object' &&
          typeof (payload as { text?: unknown }).text === 'string'
        ? (payload as { text: string }).text
        : ''
  actionPending.value = false
  if (text) {
    showNotice(text)
  }
}

function handleAction(): void {
  if (unmounted || actionPending.value || phase.value === 'idle' || !present.value) {
    return
  }
  const current = state.value
  if (!current || current.mode === 'idle') {
    return
  }
  const action = current.mode === 'paused' ? 'resume' : 'pause'
  actionPending.value = true
  notice.value = null
  clearNoticeTimer()
  void (async () => {
    try {
      if (action === 'resume') {
        await emitBallResume(current.taskId ?? null)
      } else {
        await emitBallPause(current.taskId ?? null)
      }
    } catch {
      if (unmounted) {
        return
      }
      actionPending.value = false
      showNotice(action === 'resume' ? '开始失败，请稍后重试' : '暂停失败，请稍后重试')
    }
  })()
}

function cleanupDrag(): void {
  window.removeEventListener('pointermove', handlePointerMove)
  window.removeEventListener('pointerup', handlePointerUp)
  window.removeEventListener('pointercancel', handlePointerCancel)
  window.removeEventListener('blur', handleDragWindowBlur)
  dragSession = null
}

function handleBallPointerDown(event: PointerEvent): void {
  if (unmounted || event.button !== 0 || expanded.value || !present.value) {
    return
  }
  event.preventDefault()
  cleanupDrag()

  dragSession = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    dragged: false,
  }
  window.addEventListener('pointermove', handlePointerMove)
  window.addEventListener('pointerup', handlePointerUp)
  window.addEventListener('pointercancel', handlePointerCancel)
  window.addEventListener('blur', handleDragWindowBlur)
}

function handlePointerMove(event: PointerEvent): void {
  const session = dragSession
  if (!session || session.dragged || event.pointerId !== session.pointerId) {
    return
  }
  if (
    !hasExceededDragThreshold(
      { x: session.startX, y: session.startY },
      { x: event.clientX, y: event.clientY },
      DRAG_THRESHOLD_PX,
    )
  ) {
    return
  }
  session.dragged = true
  void (async () => {
    try {
      await startBallWindowDrag()
    } catch {
      // Dragging failed; leave the ball in place.
    }
    await syncAnchorFromWindow()
  })()
}

function handlePointerUp(event: PointerEvent): void {
  const session = dragSession
  if (!session || event.pointerId !== session.pointerId) {
    return
  }
  const wasClick = !session.dragged
  const wasDragged = session.dragged
  cleanupDrag()
  if (wasDragged) {
    void syncAnchorFromWindow()
    return
  }
  if (wasClick) {
    void openCard()
  }
}

function handlePointerCancel(event: PointerEvent): void {
  const session = dragSession
  if (!session || event.pointerId !== session.pointerId) {
    return
  }
  const wasDragged = session.dragged
  cleanupDrag()
  if (wasDragged) {
    void syncAnchorFromWindow()
  }
}

function handleDragWindowBlur(): void {
  const wasDragged = dragSession?.dragged === true
  cleanupDrag()
  if (wasDragged) {
    void syncAnchorFromWindow()
  }
}

function handleBallKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return
  }
  if (expanded.value || !present.value) {
    return
  }
  event.preventDefault()
  void openCard()
}

function handleWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && expanded.value && !unmounted) {
    event.preventDefault()
    void collapseCard()
  }
}

function handleDocumentPointerDown(event: PointerEvent): void {
  if (unmounted || !expanded.value) {
    return
  }
  const card = cardRef.value
  if (card && event.target instanceof Node && card.contains(event.target)) {
    return
  }
  void collapseCard()
}

function handleWindowBlur(): void {
  if (unmounted || !expanded.value) {
    return
  }
  void collapseCard()
}

async function setupListeners(): Promise<void> {
  const register = async (pending: Promise<Unlisten>): Promise<void> => {
    try {
      const unlisten = await pending
      if (unmounted) {
        unlisten()
        return
      }
      unlisteners.push(unlisten)
    } catch {
      // Missing listeners only reduce reactive updates; restore continues.
    }
  }

  await Promise.all([
    register(
      listenBallState((next) => {
        void handleBallState(next)
      }),
    ),
    register(
      listenBallNotice((payload) => {
        handleBallNotice(payload)
      }),
    ),
    register(
      onBallWindowFocusChanged((focused) => {
        if (!focused && expanded.value) {
          void collapseCard()
        }
      }),
    ),
    register(
      onBallWindowMoved((position) => {
        handleWindowMoved(position)
      }),
    ),
  ])
}

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeydown)
  window.addEventListener('blur', handleWindowBlur)
  document.addEventListener('pointerdown', handleDocumentPointerDown)

  layoutInit = initLayout()
  void (async () => {
    await setupListeners()
    if (unmounted) {
      return
    }
    await requestStateFromMain()
  })()
})

onBeforeUnmount(() => {
  unmounted = true
  cancelLeaveAnimation()
  cleanupDrag()
  clearHandshakeTimer()
  clearNoticeTimer()
  window.removeEventListener('keydown', handleWindowKeydown)
  window.removeEventListener('blur', handleWindowBlur)
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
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
  <div
    class="ball-window"
    :class="{ 'ball-window--expanded': expanded, 'ball-window--paused': isPaused }"
    :style="windowStyle"
    :data-phase="phase"
    :data-mode="mode"
    data-testid="ball-window"
  >
    <template v-if="present">
      <div v-if="phase === 'idle'" class="ball-stage">
        <div
          class="ball"
          role="button"
          tabindex="0"
          :title="tooltipText"
          :aria-label="tooltipText"
          data-testid="ball"
          @pointerdown="handleBallPointerDown"
          @keydown="handleBallKeydown"
        >
          <span class="ball-glow" aria-hidden="true"></span>
        </div>
      </div>
      <div
        v-if="cardMounted"
        ref="cardRef"
        class="ball-card"
        :class="{ 'ball-card--visible': cardVisible }"
        :style="cardStyle"
        role="dialog"
        aria-label="工作记录"
        data-testid="ball-card"
        @pointerdown.stop
      >
        <div class="card-title" data-testid="ball-title" :title="displayTitle">
          {{ displayTitle }}
        </div>
        <div class="card-elapsed">
          <span class="elapsed-label">已记录</span>
          <span class="elapsed-value" data-testid="ball-elapsed">{{ elapsedText }}</span>
        </div>
        <div v-if="notice" class="card-notice" role="alert" data-testid="ball-notice">
          {{ notice }}
        </div>
        <button
          class="action-button"
          :class="{ 'action-button--pause': !isPaused }"
          type="button"
          data-testid="ball-pause"
          :data-action="isPaused ? 'resume' : 'pause'"
          :disabled="actionPending"
          :aria-busy="actionPending"
          @click="handleAction"
        >
          {{ isPaused ? '开始' : '暂停' }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.ball-window {
  width: 100%;
  height: 100%;
  background: transparent;
  user-select: none;
  -webkit-user-select: none;
  overflow: hidden;
}

.ball-stage {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
}

.ball {
  position: relative;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--status-doing, #2d7ff9);
  box-shadow:
    0 2px 8px rgba(16, 24, 40, 0.22),
    inset 0 0 0 3px rgba(255, 255, 255, 0.35);
  cursor: grab;
  outline: none;
}

.ball:active {
  cursor: grabbing;
}

.ball:focus-visible {
  box-shadow:
    0 0 0 2px #ffffff,
    0 0 0 4px var(--status-doing, #2d7ff9),
    0 2px 8px rgba(16, 24, 40, 0.22);
}

.ball-window[data-mode='paused'] .ball {
  background: var(--status-hold, #e0a100);
}

.ball-window[data-mode='paused'] .ball:focus-visible {
  box-shadow:
    0 0 0 2px #ffffff,
    0 0 0 4px var(--status-hold, #e0a100),
    0 2px 8px rgba(16, 24, 40, 0.22);
}

.ball-glow {
  position: absolute;
  inset: 11px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.9);
}

/*
 * Fixed to the expanded window's logical 260x150 size (CARD_WINDOW_SIZE), so
 * mounting the card before the transparent window resizes never reflows it.
 * The hidden state is the base style so entering (add --visible) and leaving
 * (remove --visible) both animate from the current computed opacity/scale.
 * The whole window and page stack stay transparent; only this card paints.
 */
.ball-card {
  position: fixed;
  top: 0;
  left: 0;
  width: 260px;
  height: 150px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 14px;
  background: var(--surface, #ffffff);
  color: var(--ink, #1f2329);
  box-shadow: 0 6px 20px rgba(16, 24, 40, 0.16);
  font-family: ui-sans-serif, system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  opacity: 0;
  pointer-events: none;
  transform: scale(var(--card-hidden-scale, 0.92));
  transform-origin: 50% 50%;
  will-change: opacity, transform;
  transition:
    opacity var(--card-leave-ms, 140ms) cubic-bezier(0.4, 0, 1, 1),
    transform var(--card-leave-ms, 140ms) cubic-bezier(0.4, 0, 1, 1);
}

.ball-card--visible {
  opacity: 1;
  pointer-events: auto;
  transform: scale(1);
  transition-duration: var(--card-enter-ms, 160ms);
  transition-timing-function: cubic-bezier(0.2, 0.8, 0.2, 1);
}

.card-title {
  flex: 0 0 auto;
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-elapsed {
  flex: 0 0 auto;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.elapsed-label {
  color: var(--muted, #6b7280);
  font-size: 12px;
}

.elapsed-value {
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.card-notice {
  flex: 0 1 auto;
  overflow: hidden;
  color: #b42318;
  font-size: 12px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.action-button {
  flex: 0 0 auto;
  margin-top: auto;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: var(--status-doing, #2d7ff9);
  color: #ffffff;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.action-button--pause {
  background: var(--status-hold, #e0a100);
  color: var(--ink, #1f2329);
}

.action-button:hover:not(:disabled) {
  filter: brightness(0.96);
}

.action-button:focus-visible {
  outline: 2px solid var(--ink, #1f2329);
  outline-offset: 2px;
}

.action-button:disabled {
  cursor: default;
  opacity: 0.6;
}
</style>

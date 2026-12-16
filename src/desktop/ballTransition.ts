import {
  CARD_WINDOW_SIZE,
  findPhysicalMonitor,
  resolveCollapsedBounds,
  resolveExpandedBounds,
  sanitizeScaleFactor,
  type BallMonitor,
  type Point,
} from '@/desktop/ballGeometry'

/** Keep in sync with the CSS transition durations in BallWindow.vue. */
export const BALL_CARD_ENTER_MS = 160
export const BALL_CARD_LEAVE_MS = 140
/** Extra timer slack after the leave transition before resizing/unmounting. */
export const BALL_CARD_LEAVE_SETTLE_MS = BALL_CARD_LEAVE_MS + 20
export const BALL_CARD_HIDDEN_SCALE = 0.92

export interface CardTransformOrigin {
  /** CSS pixels relative to the expanded card window's top-left corner. */
  x: number
  y: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * Resolves the collapsed ball center inside the expanded card window (CSS px).
 * Using it as the card's transform-origin makes the card scale/fade out of the
 * ball location even when the expanded window shifts to stay on-screen.
 */
export function resolveCardTransformOrigin(
  anchor: Point,
  monitors: BallMonitor[],
  fallbackScaleFactor = 1,
): CardTransformOrigin {
  const monitor = findPhysicalMonitor(anchor, monitors)
  const scale = sanitizeScaleFactor(monitor?.scaleFactor ?? fallbackScaleFactor)
  const collapsed = resolveCollapsedBounds(anchor, monitors, fallbackScaleFactor)
  const expanded = resolveExpandedBounds(anchor, monitors, fallbackScaleFactor)

  const centerX = collapsed.position.x + collapsed.size.width / 2
  const centerY = collapsed.position.y + collapsed.size.height / 2
  const x = (centerX - expanded.position.x) / scale
  const y = (centerY - expanded.position.y) / scale

  return {
    x: clamp(x, 0, CARD_WINDOW_SIZE.width),
    y: clamp(y, 0, CARD_WINDOW_SIZE.height),
  }
}

/** Resolves after the next animation frame, with a timer fallback for throttled windows. */
export function waitForNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let frameId: number | null = null
    let timerId: ReturnType<typeof setTimeout> | null = null
    let settled = false

    const finish = () => {
      if (settled) {
        return
      }
      settled = true
      if (frameId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(frameId)
      }
      if (timerId !== null) {
        clearTimeout(timerId)
      }
      resolve()
    }

    if (typeof requestAnimationFrame === 'function') {
      frameId = requestAnimationFrame(finish)
      timerId = setTimeout(finish, 64)
    } else {
      timerId = setTimeout(finish, 0)
    }
  })
}

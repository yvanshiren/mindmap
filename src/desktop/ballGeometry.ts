export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

export interface Rect extends Point, Size {}

export interface BallMonitor {
  /** Monitor work area in physical pixels. */
  workArea: Rect
  scaleFactor: number
}

export interface WindowBounds {
  /** Window top-left corner in physical desktop pixels. */
  position: Point
  /** Window inner size in physical pixels. */
  size: Size
}

/** Logical (CSS) ball window size. */
export const BALL_WINDOW_SIZE: Size = { width: 64, height: 64 }
/** Logical (CSS) expanded card window size. */
export const CARD_WINDOW_SIZE: Size = { width: 260, height: 150 }
export const BALL_POSITION_STORAGE_KEY = 'mindmap.ball.position'
export const DRAG_THRESHOLD_PX = 4

const BALL_POSITION_VERSION = 2

export function sanitizeScaleFactor(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1
}

/** Converts a logical window size into whole physical pixels for the given scale. */
export function scaleLogicalSize(size: Size, scaleFactor: number): Size {
  const scale = sanitizeScaleFactor(scaleFactor)
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  }
}

export function pointInRect(point: Point, rect: Rect): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  )
}

export function clampToArea(position: Point, size: Size, area: Rect): Point {
  const maxX = area.x + area.width - size.width
  const maxY = area.y + area.height - size.height
  const x = maxX < area.x ? area.x : Math.min(Math.max(position.x, area.x), maxX)
  const y = maxY < area.y ? area.y : Math.min(Math.max(position.y, area.y), maxY)
  return { x, y }
}

function distanceToRect(point: Point, rect: Rect): number {
  const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.width))
  const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.height))
  return Math.hypot(dx, dy)
}

/**
 * Finds the monitor whose physical work area contains the point. When the saved
 * point is outside every monitor (for example after unplugging a display), the
 * nearest monitor is used so the caller can clamp the window back on-screen.
 */
export function findPhysicalMonitor(point: Point, monitors: BallMonitor[]): BallMonitor | null {
  let nearest: BallMonitor | null = null
  let nearestDistance = Number.POSITIVE_INFINITY

  for (const monitor of monitors) {
    if (pointInRect(point, monitor.workArea)) {
      return monitor
    }
    const distance = distanceToRect(point, monitor.workArea)
    if (distance < nearestDistance) {
      nearestDistance = distance
      nearest = monitor
    }
  }

  return nearest ?? monitors[0] ?? null
}

/**
 * Computes window bounds in physical pixels. The ball window can move between
 * monitors with different scale factors, so bounds are always expressed in the
 * physical coordinate space shared by window positions and monitor work areas.
 * Using logical positions here would apply the window's current scale factor
 * (Tauri converts logical coordinates with the window scale) and place the
 * window incorrectly after crossing a DPI boundary.
 */
export function resolveWindowBounds(
  anchor: Point,
  logicalSize: Size,
  monitors: BallMonitor[],
  fallbackScaleFactor = 1,
): WindowBounds {
  const monitor = findPhysicalMonitor(anchor, monitors)
  const scale = sanitizeScaleFactor(monitor?.scaleFactor ?? fallbackScaleFactor)
  const size = scaleLogicalSize(logicalSize, scale)
  if (!monitor) {
    return { position: anchor, size }
  }
  return { position: clampToArea(anchor, size, monitor.workArea), size }
}

export function resolveCollapsedBounds(
  anchor: Point,
  monitors: BallMonitor[],
  fallbackScaleFactor = 1,
): WindowBounds {
  return resolveWindowBounds(anchor, BALL_WINDOW_SIZE, monitors, fallbackScaleFactor)
}

export function resolveExpandedBounds(
  anchor: Point,
  monitors: BallMonitor[],
  fallbackScaleFactor = 1,
): WindowBounds {
  return resolveWindowBounds(anchor, CARD_WINDOW_SIZE, monitors, fallbackScaleFactor)
}

export function parseStoredPosition(raw: string | null): Point | null {
  if (!raw) {
    return null
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    const { x, y } = parsed as { x?: unknown; y?: unknown }
    if (
      typeof x === 'number' &&
      Number.isFinite(x) &&
      typeof y === 'number' &&
      Number.isFinite(y)
    ) {
      return { x, y }
    }
  } catch {
    // Corrupt storage falls back to the current window position.
  }
  return null
}

function getLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readStoredBallPosition(
  storage: Pick<Storage, 'getItem'> | null = getLocalStorage(),
): Point | null {
  if (!storage) {
    return null
  }
  try {
    return parseStoredPosition(storage.getItem(BALL_POSITION_STORAGE_KEY))
  } catch {
    return null
  }
}

export function writeStoredBallPosition(
  point: Point,
  storage: Pick<Storage, 'setItem'> | null = getLocalStorage(),
): void {
  if (!storage) {
    return
  }
  try {
    storage.setItem(
      BALL_POSITION_STORAGE_KEY,
      JSON.stringify({ version: BALL_POSITION_VERSION, x: point.x, y: point.y }),
    )
  } catch {
    // Position persistence is best-effort.
  }
}

export function hasExceededDragThreshold(
  start: Point,
  current: Point,
  threshold = DRAG_THRESHOLD_PX,
): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) >= threshold
}

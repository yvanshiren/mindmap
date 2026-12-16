import type { WorkSession } from '@/types/domain'
import { formatDuration, sumSessionMs } from '@/utils/time'

export const BALL_FALLBACK_TITLE = '记录中'

export interface BallState {
  active: boolean
  taskId: string | null
  taskTitle: string
  startedAt: string | null
  serverOffsetMs: number
}

export interface BallNotice {
  text: string
}

export interface BallPausePayload {
  taskId: string | null
}

function finiteOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

export function normalizeTaskTitle(title: unknown): string {
  if (typeof title !== 'string') {
    return BALL_FALLBACK_TITLE
  }
  const trimmed = title.trim()
  return trimmed || BALL_FALLBACK_TITLE
}

export function buildBallState(input: {
  session: WorkSession | null
  title?: string | null
  serverOffsetMs?: number | null
}): BallState {
  const { session, title, serverOffsetMs } = input
  if (!session) {
    return {
      active: false,
      taskId: null,
      taskTitle: BALL_FALLBACK_TITLE,
      startedAt: null,
      serverOffsetMs: finiteOrZero(serverOffsetMs),
    }
  }

  return {
    active: true,
    taskId: session.taskId,
    taskTitle: normalizeTaskTitle(title),
    startedAt: session.startedAt,
    serverOffsetMs: finiteOrZero(serverOffsetMs),
  }
}

export function normalizeBallState(value: unknown): BallState {
  const source =
    value && typeof value === 'object' ? (value as Partial<Record<keyof BallState, unknown>>) : {}
  const active = source.active === true

  if (!active) {
    return {
      active: false,
      taskId: null,
      taskTitle: BALL_FALLBACK_TITLE,
      startedAt: null,
      serverOffsetMs: finiteOrZero(source.serverOffsetMs),
    }
  }

  return {
    active: true,
    taskId: typeof source.taskId === 'string' ? source.taskId : null,
    taskTitle: normalizeTaskTitle(source.taskTitle),
    startedAt: typeof source.startedAt === 'string' ? source.startedAt : null,
    serverOffsetMs: finiteOrZero(source.serverOffsetMs),
  }
}

/** Avoids replacing reactive ball state when a refresh re-emits identical data. */
export function ballStatesEqual(
  a: BallState | null | undefined,
  b: BallState | null | undefined,
): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b) {
    return false
  }
  return (
    a.active === b.active &&
    a.taskId === b.taskId &&
    a.taskTitle === b.taskTitle &&
    a.startedAt === b.startedAt &&
    a.serverOffsetMs === b.serverOffsetMs
  )
}

export function formatBallTooltip(title: unknown): string {
  const normalized = normalizeTaskTitle(title)
  if (normalized === BALL_FALLBACK_TITLE) {
    return BALL_FALLBACK_TITLE
  }
  return `记录中 · ${normalized}`
}

export function elapsedMsAtState(
  state: Pick<BallState, 'active' | 'taskId' | 'startedAt' | 'serverOffsetMs'>,
  nowMs = Date.now(),
): number {
  if (!state.active || !state.startedAt) {
    return 0
  }

  const offset = finiteOrZero(state.serverOffsetMs)
  const sessions: WorkSession[] = [
    {
      id: 'ball-active-session',
      taskId: state.taskId ?? '',
      startedAt: state.startedAt,
      endedAt: null,
      note: null,
      createdAt: state.startedAt,
    },
  ]
  return sumSessionMs(sessions, nowMs + offset)
}

export function formatBallElapsed(
  state: Pick<BallState, 'active' | 'taskId' | 'startedAt' | 'serverOffsetMs'>,
  nowMs = Date.now(),
): string {
  return formatDuration(elapsedMsAtState(state, nowMs))
}

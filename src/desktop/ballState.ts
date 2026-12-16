import type { WorkSession } from '@/types/domain'
import { formatDuration, sumSessionMs } from '@/utils/time'

export const BALL_FALLBACK_TITLE = '记录中'

export type BallMode = 'idle' | 'active' | 'paused'

export interface BallState {
  mode: BallMode
  /** True only when the state represents an active work session. */
  active: boolean
  taskId: string | null
  taskTitle: string
  startedAt: string | null
  endedAt: string | null
  /** Frozen duration of the just-ended session while in paused mode. */
  elapsedMs: number | null
  serverOffsetMs: number
}

export interface BallNotice {
  text: string
}

export interface BallPausePayload {
  taskId: string | null
}

export interface BallResumePayload {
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

function idleBallState(serverOffsetMs?: unknown): BallState {
  return {
    mode: 'idle',
    active: false,
    taskId: null,
    taskTitle: BALL_FALLBACK_TITLE,
    startedAt: null,
    endedAt: null,
    elapsedMs: null,
    serverOffsetMs: finiteOrZero(serverOffsetMs),
  }
}

export function buildBallState(input: {
  session: WorkSession | null
  title?: string | null
  serverOffsetMs?: number | null
}): BallState {
  const { session, title, serverOffsetMs } = input
  if (!session) {
    return idleBallState(serverOffsetMs)
  }

  return {
    mode: 'active',
    active: true,
    taskId: session.taskId,
    taskTitle: normalizeTaskTitle(title),
    startedAt: session.startedAt,
    endedAt: null,
    elapsedMs: null,
    serverOffsetMs: finiteOrZero(serverOffsetMs),
  }
}

export function buildPausedBallState(input: {
  taskId: string
  title?: string | null
  startedAt?: string | null
  endedAt?: string | null
  elapsedMs?: number | null
  serverOffsetMs?: number | null
}): BallState {
  return {
    mode: 'paused',
    active: false,
    taskId: input.taskId,
    taskTitle: normalizeTaskTitle(input.title),
    startedAt: typeof input.startedAt === 'string' ? input.startedAt : null,
    endedAt: typeof input.endedAt === 'string' ? input.endedAt : null,
    elapsedMs: Math.max(0, finiteOrZero(input.elapsedMs)),
    serverOffsetMs: finiteOrZero(input.serverOffsetMs),
  }
}

export function normalizeBallState(value: unknown): BallState {
  const source =
    value && typeof value === 'object' ? (value as Partial<Record<keyof BallState, unknown>>) : {}

  if (source.mode === 'paused') {
    const taskId = typeof source.taskId === 'string' && source.taskId.trim() ? source.taskId : null
    if (!taskId) {
      return idleBallState(source.serverOffsetMs)
    }
    return {
      mode: 'paused',
      active: false,
      taskId,
      taskTitle: normalizeTaskTitle(source.taskTitle),
      startedAt: typeof source.startedAt === 'string' ? source.startedAt : null,
      endedAt: typeof source.endedAt === 'string' ? source.endedAt : null,
      elapsedMs: Math.max(0, finiteOrZero(source.elapsedMs)),
      serverOffsetMs: finiteOrZero(source.serverOffsetMs),
    }
  }

  if (source.active === true) {
    return {
      mode: 'active',
      active: true,
      taskId: typeof source.taskId === 'string' ? source.taskId : null,
      taskTitle: normalizeTaskTitle(source.taskTitle),
      startedAt: typeof source.startedAt === 'string' ? source.startedAt : null,
      endedAt: null,
      elapsedMs: null,
      serverOffsetMs: finiteOrZero(source.serverOffsetMs),
    }
  }

  return idleBallState(source.serverOffsetMs)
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
    a.mode === b.mode &&
    a.active === b.active &&
    a.taskId === b.taskId &&
    a.taskTitle === b.taskTitle &&
    a.startedAt === b.startedAt &&
    a.endedAt === b.endedAt &&
    a.elapsedMs === b.elapsedMs &&
    a.serverOffsetMs === b.serverOffsetMs
  )
}

export function formatBallTooltip(title: unknown, mode: BallMode = 'active'): string {
  const normalized = normalizeTaskTitle(title)
  if (mode === 'paused') {
    return normalized === BALL_FALLBACK_TITLE ? '已暂停' : `已暂停 · ${normalized}`
  }
  if (normalized === BALL_FALLBACK_TITLE) {
    return BALL_FALLBACK_TITLE
  }
  return `记录中 · ${normalized}`
}

/** A paused task can only be resumed from a leaf's 已暂缓 or an in-progress task. */
export function isResumableTaskStatus(status: unknown): boolean {
  return status === 'on_hold' || status === 'in_progress'
}

export function elapsedMsAtState(
  state: Pick<
    BallState,
    'mode' | 'active' | 'taskId' | 'startedAt' | 'elapsedMs' | 'serverOffsetMs'
  >,
  nowMs = Date.now(),
): number {
  if (state.mode === 'paused') {
    return Math.max(0, finiteOrZero(state.elapsedMs))
  }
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
  state: Pick<
    BallState,
    'mode' | 'active' | 'taskId' | 'startedAt' | 'elapsedMs' | 'serverOffsetMs'
  >,
  nowMs = Date.now(),
): string {
  return formatDuration(elapsedMsAtState(state, nowMs))
}

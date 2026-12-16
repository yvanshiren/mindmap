import { describe, expect, it } from 'vitest'

import {
  BALL_FALLBACK_TITLE,
  ballStatesEqual,
  buildBallState,
  buildPausedBallState,
  elapsedMsAtState,
  formatBallElapsed,
  formatBallTooltip,
  isResumableTaskStatus,
  normalizeBallState,
  normalizeTaskTitle,
} from '@/desktop/ballState'
import type { WorkSession } from '@/types/domain'

function activeSession(overrides: Partial<WorkSession> = {}): WorkSession {
  return {
    id: 'session-1',
    taskId: 'task-1',
    startedAt: '2026-12-16T01:00:00.000Z',
    endedAt: null,
    note: null,
    createdAt: '2026-12-16T01:00:00.000Z',
    ...overrides,
  }
}

describe('ball state mapping', () => {
  it('maps an active work session with a trimmed title and server offset', () => {
    expect(
      buildBallState({
        session: activeSession(),
        title: '  写周报  ',
        serverOffsetMs: 25,
      }),
    ).toEqual({
      mode: 'active',
      active: true,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: '2026-12-16T01:00:00.000Z',
      endedAt: null,
      elapsedMs: null,
      serverOffsetMs: 25,
    })
  })

  it('maps a paused task with the frozen duration of the just-ended session', () => {
    expect(
      buildPausedBallState({
        taskId: 'task-1',
        title: '  写周报  ',
        startedAt: '2026-12-16T01:00:00.000Z',
        endedAt: '2026-12-16T01:05:00.000Z',
        elapsedMs: 5 * 60_000,
        serverOffsetMs: 25,
      }),
    ).toEqual({
      mode: 'paused',
      active: false,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: '2026-12-16T01:00:00.000Z',
      endedAt: '2026-12-16T01:05:00.000Z',
      elapsedMs: 5 * 60_000,
      serverOffsetMs: 25,
    })
    expect(buildPausedBallState({ taskId: 'task-1', elapsedMs: -5 }).elapsedMs).toBe(0)
  })

  it('falls back to 记录中 when the title is missing, empty or lookup fails', () => {
    expect(buildBallState({ session: activeSession(), title: null }).taskTitle).toBe(
      BALL_FALLBACK_TITLE,
    )
    expect(buildBallState({ session: activeSession(), title: '   ' }).taskTitle).toBe(
      BALL_FALLBACK_TITLE,
    )
    expect(normalizeTaskTitle(undefined)).toBe(BALL_FALLBACK_TITLE)
    expect(formatBallTooltip(null)).toBe('记录中')
    expect(formatBallTooltip('')).toBe('记录中')
    expect(formatBallTooltip('写周报')).toBe('记录中 · 写周报')
    expect(formatBallTooltip('写周报', 'paused')).toBe('已暂停 · 写周报')
    expect(formatBallTooltip('', 'paused')).toBe('已暂停')
  })

  it('maps idle state with the fallback title and sanitized offset', () => {
    expect(
      buildBallState({
        session: null,
        title: 'ignored',
        serverOffsetMs: Number.NaN,
      }),
    ).toEqual({
      mode: 'idle',
      active: false,
      taskId: null,
      taskTitle: BALL_FALLBACK_TITLE,
      startedAt: null,
      endedAt: null,
      elapsedMs: null,
      serverOffsetMs: 0,
    })
  })

  it('normalizes malformed payloads defensively', () => {
    expect(normalizeBallState(null)).toMatchObject({
      mode: 'idle',
      active: false,
      taskId: null,
      taskTitle: BALL_FALLBACK_TITLE,
    })
    expect(normalizeBallState({ active: true, taskId: 'task-2', taskTitle: ' ' })).toMatchObject({
      mode: 'active',
      active: true,
      taskId: 'task-2',
      taskTitle: BALL_FALLBACK_TITLE,
      startedAt: null,
      endedAt: null,
      elapsedMs: null,
      serverOffsetMs: 0,
    })
    expect(
      normalizeBallState({
        mode: 'paused',
        active: false,
        taskId: 'task-2',
        taskTitle: '写方案',
        startedAt: '2026-12-16T01:00:00.000Z',
        endedAt: '2026-12-16T01:10:00.000Z',
        elapsedMs: 10 * 60_000,
        serverOffsetMs: 5,
      }),
    ).toEqual({
      mode: 'paused',
      active: false,
      taskId: 'task-2',
      taskTitle: '写方案',
      startedAt: '2026-12-16T01:00:00.000Z',
      endedAt: '2026-12-16T01:10:00.000Z',
      elapsedMs: 10 * 60_000,
      serverOffsetMs: 5,
    })
    expect(normalizeBallState({ mode: 'paused', taskId: null, taskTitle: '写方案' })).toMatchObject(
      { mode: 'idle', active: false, taskId: null },
    )
    // Legacy payloads without `mode` still map from `active`.
    expect(normalizeBallState({ active: false, serverOffsetMs: 3 })).toMatchObject({
      mode: 'idle',
      active: false,
      serverOffsetMs: 3,
    })
  })

  it('computes elapsed time with the existing session/time utilities and frozen query time', () => {
    const state = buildBallState({
      session: activeSession(),
      title: '写周报',
      serverOffsetMs: 0,
    })
    const fiveMinutesLater = Date.parse('2026-12-16T01:05:00.000Z')

    expect(elapsedMsAtState(state, fiveMinutesLater)).toBe(5 * 60_000)
    expect(formatBallElapsed(state, fiveMinutesLater)).toBe('5 分钟')
    expect(formatBallElapsed(state, Date.parse('2026-12-16T01:00:30.000Z'))).toBe('<1 分钟')

    const withOffset = { ...state, serverOffsetMs: 10 * 60_000 }
    expect(formatBallElapsed(withOffset, fiveMinutesLater)).toBe('15 分钟')
    expect(formatBallElapsed({ ...state, active: false }, fiveMinutesLater)).toBe('<1 分钟')
  })

  it('keeps paused elapsed frozen regardless of query time or clock offset', () => {
    const paused = buildPausedBallState({
      taskId: 'task-1',
      title: '写周报',
      startedAt: '2026-12-16T01:00:00.000Z',
      endedAt: '2026-12-16T01:05:00.000Z',
      elapsedMs: 5 * 60_000,
      serverOffsetMs: 0,
    })
    const muchLater = Date.parse('2026-12-16T03:00:00.000Z')

    expect(elapsedMsAtState(paused, muchLater)).toBe(5 * 60_000)
    expect(formatBallElapsed(paused, muchLater)).toBe('5 分钟')
    expect(formatBallElapsed({ ...paused, serverOffsetMs: 60 * 60_000 }, muchLater)).toBe('5 分钟')
  })

  it('treats only on_hold and in_progress tasks as resumable', () => {
    expect(isResumableTaskStatus('on_hold')).toBe(true)
    expect(isResumableTaskStatus('in_progress')).toBe(true)
    expect(isResumableTaskStatus('todo')).toBe(false)
    expect(isResumableTaskStatus('completed')).toBe(false)
    expect(isResumableTaskStatus(null)).toBe(false)
  })

  it('compares ball states by value so duplicate refreshes can be ignored', () => {
    const state = buildBallState({
      session: activeSession(),
      title: '写周报',
      serverOffsetMs: 0,
    })
    const paused = buildPausedBallState({
      taskId: 'task-1',
      title: '写周报',
      startedAt: '2026-12-16T01:00:00.000Z',
      endedAt: '2026-12-16T01:05:00.000Z',
      elapsedMs: 5 * 60_000,
      serverOffsetMs: 0,
    })

    expect(ballStatesEqual(state, { ...state })).toBe(true)
    expect(ballStatesEqual(paused, { ...paused })).toBe(true)
    expect(ballStatesEqual(null, null)).toBe(true)
    expect(ballStatesEqual(state, null)).toBe(false)
    expect(ballStatesEqual(state, paused)).toBe(false)
    expect(ballStatesEqual(state, { ...state, taskTitle: '写方案' })).toBe(false)
    expect(ballStatesEqual(state, { ...state, taskId: 'task-2' })).toBe(false)
    expect(ballStatesEqual(state, { ...state, startedAt: '2026-12-16T01:01:00.000Z' })).toBe(false)
    expect(ballStatesEqual(state, { ...state, serverOffsetMs: 10 })).toBe(false)
    expect(ballStatesEqual(state, { ...state, active: false })).toBe(false)
    expect(ballStatesEqual(state, { ...state, mode: 'paused' })).toBe(false)
    expect(ballStatesEqual(paused, { ...paused, elapsedMs: 6 * 60_000 })).toBe(false)
    expect(ballStatesEqual(paused, { ...paused, endedAt: '2026-12-16T01:06:00.000Z' })).toBe(false)
  })
})

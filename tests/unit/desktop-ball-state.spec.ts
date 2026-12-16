import { describe, expect, it } from 'vitest'

import {
  BALL_FALLBACK_TITLE,
  ballStatesEqual,
  buildBallState,
  elapsedMsAtState,
  formatBallElapsed,
  formatBallTooltip,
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
      active: true,
      taskId: 'task-1',
      taskTitle: '写周报',
      startedAt: '2026-12-16T01:00:00.000Z',
      serverOffsetMs: 25,
    })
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
  })

  it('maps idle state with the fallback title and sanitized offset', () => {
    expect(
      buildBallState({
        session: null,
        title: 'ignored',
        serverOffsetMs: Number.NaN,
      }),
    ).toEqual({
      active: false,
      taskId: null,
      taskTitle: BALL_FALLBACK_TITLE,
      startedAt: null,
      serverOffsetMs: 0,
    })
  })

  it('normalizes malformed payloads defensively', () => {
    expect(normalizeBallState(null)).toMatchObject({
      active: false,
      taskId: null,
      taskTitle: BALL_FALLBACK_TITLE,
    })
    expect(normalizeBallState({ active: true, taskId: 'task-2', taskTitle: ' ' })).toMatchObject({
      active: true,
      taskId: 'task-2',
      taskTitle: BALL_FALLBACK_TITLE,
      startedAt: null,
      serverOffsetMs: 0,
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

  it('compares ball states by value so duplicate refreshes can be ignored', () => {
    const state = buildBallState({
      session: activeSession(),
      title: '写周报',
      serverOffsetMs: 0,
    })

    expect(ballStatesEqual(state, { ...state })).toBe(true)
    expect(ballStatesEqual(null, null)).toBe(true)
    expect(ballStatesEqual(state, null)).toBe(false)
    expect(ballStatesEqual(state, { ...state, taskTitle: '写方案' })).toBe(false)
    expect(ballStatesEqual(state, { ...state, taskId: 'task-2' })).toBe(false)
    expect(ballStatesEqual(state, { ...state, startedAt: '2026-12-16T01:01:00.000Z' })).toBe(false)
    expect(ballStatesEqual(state, { ...state, serverOffsetMs: 10 })).toBe(false)
    expect(ballStatesEqual(state, { ...state, active: false })).toBe(false)
  })
})

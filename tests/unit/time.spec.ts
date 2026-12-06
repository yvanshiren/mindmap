import { describe, expect, it } from 'vitest'

import type { WorkSession } from '@/types/domain'
import { formatDuration, sumSessionMs } from '@/utils/time'

function session(overrides: Partial<WorkSession>): WorkSession {
  return {
    id: 'session-1',
    taskId: 'task-1',
    startedAt: '2026-12-06T01:00:00.000Z',
    endedAt: '2026-12-06T01:30:00.000Z',
    note: null,
    createdAt: '2026-12-06T01:00:00.000Z',
    ...overrides,
  }
}

describe('time utilities', () => {
  it('formats sub-minute and hour/minute durations', () => {
    expect(formatDuration(0)).toBe('<1 分钟')
    expect(formatDuration(59_999)).toBe('<1 分钟')
    expect(formatDuration(60_000)).toBe('1 分钟')
    expect(formatDuration(3_600_000)).toBe('1 小时')
    expect(formatDuration(5_400_000)).toBe('1 小时 30 分钟')
  })

  it('sums ended and active sessions using the supplied query time', () => {
    const sessions = [
      session({}),
      session({
        id: 'session-2',
        startedAt: '2026-12-06T02:00:00.000Z',
        endedAt: null,
      }),
    ]

    expect(sumSessionMs(sessions, Date.parse('2026-12-06T02:10:00.000Z'))).toBe(40 * 60_000)
  })
})

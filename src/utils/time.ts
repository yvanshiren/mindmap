import type { WorkSession } from '@/types/domain'

export function formatDuration(milliseconds: number): string {
  const totalMinutes = Math.floor(Math.max(0, milliseconds) / 60_000)
  if (totalMinutes < 1) {
    return '<1 分钟'
  }

  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) {
    return `${minutes} 分钟`
  }
  if (minutes === 0) {
    return `${hours} 小时`
  }
  return `${hours} 小时 ${minutes} 分钟`
}

export function sumSessionMs(sessions: WorkSession[], nowMs = Date.now()): number {
  return sessions.reduce((total, session) => {
    const startedAt = Date.parse(session.startedAt)
    const endedAt = session.endedAt ? Date.parse(session.endedAt) : nowMs
    if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt)) {
      return total
    }
    return total + Math.max(0, endedAt - startedAt)
  }, 0)
}

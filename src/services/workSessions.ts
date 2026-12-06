import { getSupabaseClient } from '@/services/supabase'
import type { AffectedTask, TaskStatus, WorkSession } from '@/types/domain'

export type WorkSessionErrorCode =
  | 'NOT_AUTHENTICATED'
  | 'TASK_NOT_FOUND'
  | 'SESSION_TASK_MISMATCH'
  | 'SESSION_ACTIVE'
  | 'TASK_HAS_CHILDREN'
  | 'NETWORK'
  | 'UNKNOWN'

export class WorkSessionError extends Error {
  code: WorkSessionErrorCode

  constructor(code: WorkSessionErrorCode, message: string) {
    super(message)
    this.name = 'WorkSessionError'
    this.code = code
  }
}

interface WorkSessionRow {
  id: string
  task_id: string
  started_at: string
  ended_at: string | null
  note: string | null
  created_at: string
}

export interface StartWorkSessionResult {
  session: WorkSession
  serverNow: string
  affectedTasks: AffectedTask[]
}

export interface PauseWorkSessionResult {
  session: WorkSession | null
  serverNow: string
  affectedTasks: AffectedTask[]
}

export interface SetTaskStatusResult {
  status: TaskStatus
  completedAt: string | null
  activeSession: WorkSession | null
  serverNow: string
  affectedTasks: AffectedTask[]
}

function toAffectedTasks(value: unknown): AffectedTask[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.map((item) => {
    const row = item as { id: string; status: TaskStatus; completedAt: string | null }
    return {
      id: row.id,
      status: row.status,
      completedAt: row.completedAt,
    }
  })
}

function toWorkSession(row: WorkSessionRow): WorkSession {
  return {
    id: row.id,
    taskId: row.task_id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    note: row.note,
    createdAt: row.created_at,
  }
}

function mapError(error: unknown): WorkSessionError {
  if (error instanceof WorkSessionError) {
    return error
  }

  const value = error as { message?: unknown; code?: unknown }
  const detail = `${String(value?.code ?? '')} ${String(value?.message ?? (error instanceof Error ? error.message : ''))}`

  if (detail.includes('NOT_AUTHENTICATED')) {
    return new WorkSessionError('NOT_AUTHENTICATED', '登录已失效，请重新登录')
  }
  if (detail.includes('TASK_NOT_FOUND')) {
    return new WorkSessionError('TASK_NOT_FOUND', '任务不存在或已删除')
  }
  if (detail.includes('SESSION_TASK_MISMATCH')) {
    return new WorkSessionError('SESSION_TASK_MISMATCH', '当前活动任务已变化，请刷新后重试')
  }
  if (detail.includes('SESSION_ACTIVE')) {
    return new WorkSessionError('SESSION_ACTIVE', '活动记录不能删除')
  }
  if (detail.includes('TASK_HAS_CHILDREN')) {
    return new WorkSessionError('TASK_HAS_CHILDREN', '包含子任务，状态由子任务自动决定')
  }
  if (
    error instanceof TypeError ||
    /failed to fetch|fetch failed|load failed|network ?error|network request failed|net::err/i.test(
      detail,
    )
  ) {
    return new WorkSessionError('NETWORK', '网络连接失败，请检查网络后重试')
  }

  const message = String(value?.message ?? '')
  return new WorkSessionError('UNKNOWN', message || '操作失败，请稍后重试')
}

async function run<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    throw mapError(error)
  }
}

export async function startWorkSession(taskId: string): Promise<StartWorkSessionResult> {
  return run(async () => {
    const { data, error } = await getSupabaseClient().rpc('start_work_session', {
      p_task_id: taskId,
    })
    if (error) {
      throw error
    }

    const result = data as unknown as {
      session: WorkSessionRow
      server_now: string
      affectedTasks?: unknown
    } | null
    if (!result?.session) {
      throw new WorkSessionError('UNKNOWN', '开始记录失败：服务端未返回记录')
    }
    return {
      session: toWorkSession(result.session),
      serverNow: result.server_now,
      affectedTasks: toAffectedTasks(result.affectedTasks),
    }
  })
}

export async function pauseActiveSession(expectedTaskId?: string): Promise<PauseWorkSessionResult> {
  return run(async () => {
    const { data, error } = await getSupabaseClient().rpc('pause_active_session', {
      p_expected_task_id: expectedTaskId,
    })
    if (error) {
      throw error
    }

    const result = data as unknown as {
      session: WorkSessionRow | null
      server_now: string
      affectedTasks?: unknown
    } | null
    return {
      session: result?.session ? toWorkSession(result.session) : null,
      serverNow: result?.server_now ?? new Date().toISOString(),
      affectedTasks: toAffectedTasks(result?.affectedTasks),
    }
  })
}

export async function setTaskStatus(
  taskId: string,
  status: TaskStatus,
): Promise<SetTaskStatusResult> {
  return run(async () => {
    const { data, error } = await getSupabaseClient().rpc('set_task_status', {
      p_task_id: taskId,
      p_status: status,
    })
    if (error) {
      throw error
    }

    const result = data as unknown as {
      task: { status: TaskStatus; completed_at: string | null }
      activeSession: WorkSessionRow | null
      server_now: string
      affectedTasks?: unknown
    } | null
    if (!result?.task) {
      throw new WorkSessionError('UNKNOWN', '更新任务状态失败：服务端未返回任务')
    }
    return {
      status: result.task.status,
      completedAt: result.task.completed_at,
      activeSession: result.activeSession ? toWorkSession(result.activeSession) : null,
      serverNow: result.server_now,
      affectedTasks: toAffectedTasks(result.affectedTasks),
    }
  })
}

export async function listTaskSessions(taskId: string): Promise<WorkSession[]> {
  return run(async () => {
    const { data, error } = await getSupabaseClient()
      .from('work_sessions')
      .select('*')
      .eq('task_id', taskId)
      .order('started_at', { ascending: false })
    if (error) {
      throw error
    }
    return ((data ?? []) as WorkSessionRow[]).map(toWorkSession)
  })
}

export async function listSessionsForTaskIds(taskIds: string[]): Promise<WorkSession[]> {
  if (taskIds.length === 0) {
    return []
  }

  return run(async () => {
    const { data, error } = await getSupabaseClient()
      .from('work_sessions')
      .select('*')
      .in('task_id', taskIds)
      .order('started_at', { ascending: false })
    if (error) {
      throw error
    }
    return ((data ?? []) as WorkSessionRow[]).map(toWorkSession)
  })
}

export async function updateSessionNote(sessionId: string, note: string): Promise<void> {
  return run(async () => {
    const { error } = await getSupabaseClient().rpc('update_session_note', {
      p_session_id: sessionId,
      p_note: note,
    })
    if (error) {
      throw error
    }
  })
}

export async function deleteWorkSession(sessionId: string): Promise<void> {
  return run(async () => {
    const { error } = await getSupabaseClient().rpc('delete_work_session', {
      p_session_id: sessionId,
    })
    if (error) {
      throw error
    }
  })
}

export async function getActiveSession(): Promise<WorkSession | null> {
  return run(async () => {
    const { data, error } = await getSupabaseClient()
      .from('work_sessions')
      .select('*')
      .is('ended_at', null)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) {
      throw error
    }
    return data ? toWorkSession(data as WorkSessionRow) : null
  })
}

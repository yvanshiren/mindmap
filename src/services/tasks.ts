import { getSupabaseClient } from '@/services/supabase'
import type { AffectedTask, StructureNode, Task, TaskStatus } from '@/types/domain'
import type { Database } from '@/types/db'

type TaskRow = Database['public']['Tables']['tasks']['Row']

function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    mapId: row.map_id,
    mexId: row.mex_id,
    parentId: row.parent_id,
    title: row.title,
    status: row.status as TaskStatus,
    sortOrder: row.sort_order,
    completedAt: row.completed_at,
  }
}

export async function loadTasks(mapId: string): Promise<Task[]> {
  const { data, error } = await getSupabaseClient()
    .from('tasks')
    .select('*')
    .eq('map_id', mapId)
    .is('deleted_at', null)
    .order('parent_id', { ascending: true, nullsFirst: true })
    .order('sort_order', { ascending: true })

  if (error) {
    throw new Error(`加载任务失败：${error.message}`)
  }

  return ((data ?? []) as TaskRow[]).map(toTask)
}

export async function loadTasksByMexIds(mapId: string, mexIds: string[]): Promise<Task[]> {
  if (mexIds.length === 0) {
    return []
  }

  const { data, error } = await getSupabaseClient()
    .from('tasks')
    .select('id,map_id,mex_id,parent_id,title,status,sort_order,completed_at')
    .eq('map_id', mapId)
    .in('mex_id', mexIds)
    .is('deleted_at', null)

  if (error) {
    throw new Error(`加载新增任务失败：${error.message}`)
  }

  return ((data ?? []) as TaskRow[]).map(toTask)
}

export async function getTaskTitle(taskId: string): Promise<string | null> {
  const { data, error } = await getSupabaseClient()
    .from('tasks')
    .select('title')
    .eq('id', taskId)
    .is('deleted_at', null)
    .maybeSingle()

  if (error) {
    throw new Error(`加载任务标题失败：${error.message}`)
  }

  const title = (data as { title?: unknown } | null)?.title
  return typeof title === 'string' ? title : null
}

export interface BallTaskInfo {
  id: string
  title: string
  status: TaskStatus
  mapId: string
}

/** Reads lightweight task info used to validate a paused floating-ball task. */
export async function getTaskBallInfo(taskId: string): Promise<BallTaskInfo | null> {
  const { data, error } = await getSupabaseClient()
    .from('tasks')
    .select('id,title,status,map_id')
    .eq('id', taskId)
    .is('deleted_at', null)
    .maybeSingle()

  if (error) {
    throw new Error(`加载任务状态失败：${error.message}`)
  }

  if (!data) {
    return null
  }
  const row = data as { id: string; title: string; status: TaskStatus; map_id: string }
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    mapId: row.map_id,
  }
}

export interface SyncStructureResult {
  revision: number
  activeSession: unknown | null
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

export async function syncMapStructure(
  mapId: string,
  baseRevision: number,
  nodes: StructureNode[],
): Promise<SyncStructureResult> {
  const { data, error } = await getSupabaseClient().rpc('sync_map_structure', {
    p_map_id: mapId,
    p_base_revision: baseRevision,
    p_nodes: nodes,
  })

  if (error) {
    const syncError = new Error(error.message)
    syncError.name = error.message.includes('REVISION_CONFLICT')
      ? 'REVISION_CONFLICT'
      : 'STRUCTURE_SYNC_ERROR'
    throw syncError
  }

  const result = data as unknown as
    | (Omit<SyncStructureResult, 'affectedTasks'> & {
        affectedTasks?: unknown
      })
    | null
  if (!result || typeof result.revision !== 'number') {
    throw new Error('结构保存失败：服务端未返回 revision')
  }

  return {
    revision: result.revision,
    activeSession: result.activeSession,
    affectedTasks: toAffectedTasks(result.affectedTasks),
  }
}

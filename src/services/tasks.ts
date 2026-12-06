import { getSupabaseClient } from '@/services/supabase'
import type { StructureNode, Task, TaskStatus } from '@/types/domain'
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

export interface SyncStructureResult {
  revision: number
  activeSession: unknown | null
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

  const result = data as unknown as SyncStructureResult | null
  if (!result || typeof result.revision !== 'number') {
    throw new Error('结构保存失败：服务端未返回 revision')
  }

  return result
}

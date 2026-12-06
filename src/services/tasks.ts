import { getSupabaseClient } from '@/services/supabase'
import type { Task, TaskStatus } from '@/types/domain'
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

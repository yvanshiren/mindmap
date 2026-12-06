import { getSupabaseClient } from '@/services/supabase'
import type { TaskMap } from '@/types/domain'
import type { Database } from '@/types/db'

type TaskMapRow = Database['public']['Tables']['task_maps']['Row']

interface CreateMapResult {
  map: TaskMapRow
}

function toTaskMap(row: TaskMapRow): TaskMap {
  return {
    id: row.id,
    title: row.title,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listMaps(): Promise<TaskMap[]> {
  const { data, error } = await getSupabaseClient()
    .from('task_maps')
    .select('*')
    .order('updated_at', { ascending: false })

  if (error) {
    throw new Error(`加载任务空间失败：${error.message}`)
  }

  return ((data ?? []) as TaskMapRow[]).map(toTaskMap)
}

export async function createMap(title: string): Promise<TaskMap> {
  const { data, error } = await getSupabaseClient().rpc('create_task_map', {
    p_title: title.trim(),
  })

  if (error) {
    throw new Error(`创建任务空间失败：${error.message}`)
  }

  const result = data as unknown as CreateMapResult | null
  if (!result?.map) {
    throw new Error('创建任务空间失败：服务端未返回空间数据')
  }

  return toTaskMap(result.map)
}

export async function renameMap(id: string, title: string): Promise<TaskMap> {
  const { data, error } = await getSupabaseClient()
    .from('task_maps')
    .update({ title: title.trim() })
    .eq('id', id)
    .select('*')
    .single()

  if (error || !data) {
    throw new Error(`重命名任务空间失败：${error?.message ?? '未返回空间数据'}`)
  }

  return toTaskMap(data as TaskMapRow)
}

export async function deleteMap(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('delete_task_map', {
    p_map_id: id,
  })

  if (error) {
    throw new Error(`删除任务空间失败：${error.message}`)
  }
}

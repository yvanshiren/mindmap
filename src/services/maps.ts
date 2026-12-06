import { getSupabaseClient } from '@/services/supabase'
import type { TaskMap, TaskMapLayout } from '@/types/domain'
import type { Database } from '@/types/db'
import { DEFAULT_MAP_LAYOUT } from '@/utils/layout'

type TaskMapRow = Database['public']['Tables']['task_maps']['Row']

interface CreateMapResult {
  map: TaskMapRow
}

function toTaskMap(row: TaskMapRow): TaskMap {
  return {
    id: row.id,
    title: row.title,
    revision: row.revision,
    layout: (row.layout as TaskMapLayout | null) ?? DEFAULT_MAP_LAYOUT,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listMaps(): Promise<TaskMap[]> {
  const { data, error } = await getSupabaseClient()
    .from('task_maps')
    .select('id,title,revision,layout,created_at,updated_at')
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

export async function updateLayout(id: string, layout: TaskMapLayout): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('task_maps')
    .update({ layout })
    .eq('id', id)

  if (error) {
    throw new Error(`保存空间布局失败：${error.message}`)
  }
}

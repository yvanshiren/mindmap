import { getSupabaseClient } from '@/services/supabase'
import type { TaskMap, TaskMapLayout, TaskStatus } from '@/types/domain'
import type { Database } from '@/types/db'
import { DEFAULT_MAP_LAYOUT } from '@/utils/layout'

type TaskMapRow = Database['public']['Tables']['task_maps']['Row']

interface CreateMapResult {
  map: TaskMapRow
  rootTask: RootTaskRow
}

interface RootTaskRow {
  id: string
  map_id: string
  status: string
  completed_at: string | null
}

function toTaskMap(row: TaskMapRow, rootTask: RootTaskRow | null): TaskMap {
  return {
    id: row.id,
    title: row.title,
    revision: row.revision,
    layout: (row.layout as TaskMapLayout | null) ?? DEFAULT_MAP_LAYOUT,
    rootTaskId: rootTask?.id ?? null,
    rootStatus: (rootTask?.status as TaskStatus | undefined) ?? 'todo',
    rootCompletedAt: rootTask?.completed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listMaps(): Promise<TaskMap[]> {
  const client = getSupabaseClient()
  const [mapsResult, rootsResult] = await Promise.all([
    client
      .from('task_maps')
      .select('id,title,revision,layout,created_at,updated_at')
      .order('updated_at', { ascending: false }),
    client
      .from('tasks')
      .select('id,map_id,status,completed_at')
      .is('parent_id', null)
      .is('deleted_at', null),
  ])

  if (mapsResult.error || rootsResult.error) {
    throw new Error(
      `加载任务空间失败：${mapsResult.error?.message ?? rootsResult.error?.message ?? '未知错误'}`,
    )
  }

  const rootsByMapId = new Map(
    ((rootsResult.data ?? []) as RootTaskRow[]).map((root) => [root.map_id, root]),
  )
  return ((mapsResult.data ?? []) as TaskMapRow[]).map((map) =>
    toTaskMap(map, rootsByMapId.get(map.id) ?? null),
  )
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

  return toTaskMap(result.map, result.rootTask)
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

  return toTaskMap(data as TaskMapRow, null)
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

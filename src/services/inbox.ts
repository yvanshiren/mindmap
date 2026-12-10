import { getSupabaseClient } from '@/services/supabase'
import type { Database } from '@/types/db'
import type {
  AffectedTask,
  InboxItem,
  InboxItemStatus,
  Task,
  TaskMap,
  TaskMapLayout,
  TaskStatus,
} from '@/types/domain'
import { DEFAULT_MAP_LAYOUT } from '@/utils/layout'

export type InboxErrorCode =
  | 'ITEM_NOT_FOUND'
  | 'ITEM_NOT_PENDING'
  | 'INVALID_TITLE'
  | 'MAP_NOT_FOUND'
  | 'PARENT_NOT_FOUND'
  | 'NODE_LIMIT'
  | 'NETWORK'
  | 'UNKNOWN'

export class InboxError extends Error {
  code: InboxErrorCode

  constructor(code: InboxErrorCode, message: string) {
    super(message)
    this.name = 'InboxError'
    this.code = code
  }
}

interface InboxItemRow {
  id: string
  content: string
  status: string
  target_task_id: string | null
  created_at: string
  updated_at: string
}

interface TaskRow {
  id: string
  map_id: string
  mex_id: string
  parent_id: string | null
  title: string
  status: string
  sort_order: number
  completed_at: string | null
}

type TaskMapRow = Database['public']['Tables']['task_maps']['Row']

export interface ConvertInboxResult {
  tasks: Task[]
  revision: number
  affectedTasks: AffectedTask[]
}

export interface ConvertInboxToNewMapResult {
  map: TaskMap
  rootTask: Task
  item: InboxItem
}

function toTaskMap(row: TaskMapRow, rootTask: Task): TaskMap {
  return {
    id: row.id,
    title: row.title,
    revision: row.revision,
    layout: (row.layout as TaskMapLayout | null) ?? DEFAULT_MAP_LAYOUT,
    rootTaskId: rootTask.id,
    rootStatus: rootTask.status,
    rootCompletedAt: rootTask.completedAt,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toInboxItem(row: InboxItemRow): InboxItem {
  return {
    id: row.id,
    content: row.content,
    status: row.status as InboxItemStatus,
    targetTaskId: row.target_task_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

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

function toAffectedTasks(value: unknown): AffectedTask[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.map((item) => {
    const row = item as { id: string; status: TaskStatus; completedAt: string | null }
    return { id: row.id, status: row.status, completedAt: row.completedAt }
  })
}

function mapError(error: unknown): InboxError {
  if (error instanceof InboxError) {
    return error
  }
  const value = error as { message?: unknown; code?: unknown }
  const detail = `${String(value?.code ?? '')} ${String(value?.message ?? (error instanceof Error ? error.message : ''))}`

  if (detail.includes('ITEM_NOT_FOUND')) {
    return new InboxError('ITEM_NOT_FOUND', '收件箱条目不存在或已被删除')
  }
  if (detail.includes('ITEM_NOT_PENDING')) {
    return new InboxError('ITEM_NOT_PENDING', '条目已被转化，请刷新后重试')
  }
  if (detail.includes('INVALID_TITLE')) {
    return new InboxError('INVALID_TITLE', '标题无效，无法创建任务空间')
  }
  if (detail.includes('MAP_NOT_FOUND')) {
    return new InboxError('MAP_NOT_FOUND', '任务空间不存在或已删除')
  }
  if (detail.includes('PARENT_NOT_FOUND')) {
    return new InboxError('PARENT_NOT_FOUND', '父任务不存在，请重新选择')
  }
  if (detail.includes('NODE_LIMIT')) {
    return new InboxError('NODE_LIMIT', '任务空间节点已达上限')
  }
  if (
    error instanceof TypeError ||
    /failed to fetch|fetch failed|load failed|network ?error|network request failed|net::err/i.test(
      detail,
    )
  ) {
    return new InboxError('NETWORK', '网络连接失败，请检查网络后重试')
  }

  const message = String(value?.message ?? '')
  return new InboxError('UNKNOWN', message || '收件箱操作失败，请稍后重试')
}

async function run<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    throw mapError(error)
  }
}

export async function listInboxItems(): Promise<InboxItem[]> {
  return run(async () => {
    const { data, error } = await getSupabaseClient()
      .from('inbox_items')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) {
      throw error
    }
    return ((data ?? []) as InboxItemRow[]).map(toInboxItem)
  })
}

export async function captureInboxItem(content: string): Promise<InboxItem> {
  return run(async () => {
    const client = getSupabaseClient()
    const {
      data: { session },
    } = await client.auth.getSession()
    if (!session?.user) {
      throw new InboxError('UNKNOWN', '登录已失效，请重新登录')
    }

    const { data, error } = await client
      .from('inbox_items')
      .insert({ user_id: session.user.id, content: content.trim() })
      .select('*')
      .single()
    if (error || !data) {
      throw error ?? new Error('未返回收件箱条目')
    }
    return toInboxItem(data as InboxItemRow)
  })
}

export async function updateInboxContent(id: string, content: string): Promise<InboxItem> {
  return run(async () => {
    const { data, error } = await getSupabaseClient()
      .from('inbox_items')
      .update({ content: content.trim() })
      .eq('id', id)
      .select('*')
      .single()
    if (error || !data) {
      throw error ?? new Error('未返回收件箱条目')
    }
    return toInboxItem(data as InboxItemRow)
  })
}

export async function deleteInboxItem(id: string): Promise<void> {
  return run(async () => {
    const { error } = await getSupabaseClient().from('inbox_items').delete().eq('id', id)
    if (error) {
      throw error
    }
  })
}

export async function convertInboxItems(
  ids: string[],
  mapId: string,
  parentMexId?: string,
): Promise<ConvertInboxResult> {
  return run(async () => {
    const { data, error } = await getSupabaseClient().rpc('convert_inbox_items', {
      p_item_ids: ids,
      p_map_id: mapId,
      p_parent_mex_id: parentMexId,
    })
    if (error) {
      throw error
    }

    const result = data as unknown as {
      tasks?: TaskRow[]
      revision: number
      affectedTasks?: unknown
    } | null
    if (!result || typeof result.revision !== 'number') {
      throw new Error('转化失败：服务端未返回 revision')
    }
    return {
      tasks: (result.tasks ?? []).map(toTask),
      revision: result.revision,
      affectedTasks: toAffectedTasks(result.affectedTasks),
    }
  })
}

export async function convertInboxItemToNewMap(
  itemId: string,
): Promise<ConvertInboxToNewMapResult> {
  return run(async () => {
    const { data, error } = await getSupabaseClient().rpc('convert_inbox_item_to_new_map', {
      p_item_id: itemId,
    })
    if (error) {
      throw error
    }

    const result = data as unknown as {
      map?: TaskMapRow
      rootTask?: TaskRow
      item?: InboxItemRow
    } | null
    if (!result?.map || !result.rootTask || !result.item) {
      throw new Error('转化失败：服务端未返回完整数据')
    }

    const rootTask = toTask(result.rootTask)
    return {
      map: toTaskMap(result.map, rootTask),
      rootTask,
      item: toInboxItem(result.item),
    }
  })
}

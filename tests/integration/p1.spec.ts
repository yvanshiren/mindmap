import { randomUUID } from 'node:crypto'

import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  createAdminClient,
  createTestUser,
  deleteTestUser,
  loadTestEnv,
  signInUser,
  type TestUser,
} from './helpers'

interface TaskMapRow {
  id: string
  user_id: string
  title: string
  revision: number
  created_at: string
  updated_at: string
}

interface TaskRow {
  id: string
  user_id: string
  map_id: string
  parent_id: string | null
  mex_id: string
  title: string
  status: string
  sort_order: number
  completed_at: string | null
  deleted_at: string | null
}

interface WorkSessionRow {
  id: string
  user_id: string
  task_id: string
  started_at: string
  ended_at: string | null
  note: string | null
}

interface InboxItemRow {
  id: string
  user_id: string
  content: string
  status: string
  target_task_id: string | null
}

interface CreateMapResult {
  map: TaskMapRow
  rootTask: TaskRow
}

interface SyncNode {
  mexId: string
  parentMexId: string | null
  title: string
  sortOrder: number
}

interface SyncResult {
  revision: number
  activeSession: WorkSessionRow | null
  affectedTasks?: AffectedTask[]
}

interface SessionResult {
  session: WorkSessionRow | null
  task?: TaskRow
  server_now: string
  affectedTasks?: AffectedTask[]
}

interface AffectedTask {
  id: string
  status: string
  completedAt: string | null
}

interface StatusResult {
  task: TaskRow
  activeSession: WorkSessionRow | null
  server_now: string
  affectedTasks?: AffectedTask[]
}

interface ConvertResult {
  tasks: TaskRow[]
  revision: number
  affectedTasks?: AffectedTask[]
}

function expectDbError(error: { message: string } | null, code: string): void {
  expect(error).not.toBeNull()
  expect(error?.message ?? '').toContain(code)
}

async function createMap(client: SupabaseClient, title: string): Promise<CreateMapResult> {
  const { data, error } = await client.rpc('create_task_map', { p_title: title })
  if (error) {
    throw new Error(`create_task_map 失败：${error.message}`)
  }
  return data as CreateMapResult
}

async function syncMap(
  client: SupabaseClient,
  mapId: string,
  baseRevision: number,
  nodes: SyncNode[],
): Promise<SyncResult> {
  const { data, error } = await client.rpc('sync_map_structure', {
    p_map_id: mapId,
    p_base_revision: baseRevision,
    p_nodes: nodes,
  })
  if (error) {
    throw new Error(`sync_map_structure 失败：${error.message}`)
  }
  return data as SyncResult
}

async function fetchMap(client: SupabaseClient, mapId: string): Promise<TaskMapRow> {
  const { data, error } = await client.from('task_maps').select('*').eq('id', mapId).single()
  if (error || !data) {
    throw new Error(`读取 task_maps 失败：${error?.message ?? '无数据'}`)
  }
  return data as TaskMapRow
}

async function fetchTasks(client: SupabaseClient, mapId: string): Promise<TaskRow[]> {
  const { data, error } = await client.from('tasks').select('*').eq('map_id', mapId)
  if (error) {
    throw new Error(`读取 tasks 失败：${error.message}`)
  }
  return (data ?? []) as TaskRow[]
}

async function fetchActiveSessions(client: SupabaseClient): Promise<WorkSessionRow[]> {
  const { data, error } = await client.from('work_sessions').select('*').is('ended_at', null)
  if (error) {
    throw new Error(`读取 work_sessions 失败：${error.message}`)
  }
  return (data ?? []) as WorkSessionRow[]
}

async function insertInboxItem(
  client: SupabaseClient,
  userId: string,
  content: string,
): Promise<InboxItemRow> {
  const { data, error } = await client
    .from('inbox_items')
    .insert({ user_id: userId, content })
    .select('*')
    .single()
  if (error || !data) {
    throw new Error(`插入 inbox_items 失败：${error?.message ?? '无数据'}`)
  }
  return data as InboxItemRow
}

async function startSessionResult(
  client: SupabaseClient,
  taskId: string,
): Promise<SessionResult> {
  const { data, error } = await client.rpc('start_work_session', { p_task_id: taskId })
  if (error) {
    throw new Error(`start_work_session 失败：${error.message}`)
  }
  return data as SessionResult
}

async function startSession(client: SupabaseClient, taskId: string): Promise<WorkSessionRow> {
  const result = await startSessionResult(client, taskId)
  if (!result.session) {
    throw new Error('start_work_session 未返回 session')
  }
  return result.session
}

async function pauseSessionResult(
  client: SupabaseClient,
  expectedTaskId?: string,
): Promise<SessionResult> {
  const { data, error } = await client.rpc('pause_active_session', {
    p_expected_task_id: expectedTaskId ?? null,
  })
  if (error) {
    throw new Error(`pause_active_session 失败：${error.message}`)
  }
  return data as SessionResult
}

async function pauseSession(
  client: SupabaseClient,
  expectedTaskId?: string,
): Promise<WorkSessionRow | null> {
  return (await pauseSessionResult(client, expectedTaskId)).session
}

async function setStatus(
  client: SupabaseClient,
  taskId: string,
  status: string,
): Promise<StatusResult> {
  const { data, error } = await client.rpc('set_task_status', {
    p_task_id: taskId,
    p_status: status,
  })
  if (error) {
    throw new Error(`set_task_status 失败：${error.message}`)
  }
  return data as StatusResult
}

function taskByMex(tasks: TaskRow[], mexId: string): TaskRow {
  const task = tasks.find((item) => item.mex_id === mexId)
  expect(task).toBeDefined()
  return task as TaskRow
}

let admin: SupabaseClient
let userA: TestUser
let userB: TestUser
let clientA: SupabaseClient
let clientB: SupabaseClient

beforeAll(async () => {
  const env = loadTestEnv()
  admin = createAdminClient()
  userA = await createTestUser(admin, 'a')
  userB = await createTestUser(admin, 'b')
  clientA = await signInUser(env.url, env.anonKey, userA.email, userA.password)
  clientB = await signInUser(env.url, env.anonKey, userB.email, userB.password)
})

afterAll(async () => {
  if (!admin) {
    return
  }
  try {
    if (userA) {
      await deleteTestUser(admin, userA.id)
    }
  } finally {
    if (userB) {
      await deleteTestUser(admin, userB.id)
    }
  }
})

describe('P1 database integration', () => {
  let mapA: TaskMapRow
  let rootA: TaskRow

  it('isolates data between users', async () => {
    const mapB = await createMap(clientB, 'B Map')
    await startSession(clientB, mapB.rootTask.id)
    await insertInboxItem(clientB, userB.id, 'B inbox')

    const { data: mapsSeenByA } = await clientA.from('task_maps').select('id').eq('id', mapB.map.id)
    expect(mapsSeenByA ?? []).toHaveLength(0)

    const { data: tasksSeenByA } = await clientA.from('tasks').select('id').eq('map_id', mapB.map.id)
    expect(tasksSeenByA ?? []).toHaveLength(0)

    const { data: sessionsSeenByA } = await clientA
      .from('work_sessions')
      .select('id')
      .eq('user_id', userB.id)
    expect(sessionsSeenByA ?? []).toHaveLength(0)

    const { data: inboxSeenByA } = await clientA
      .from('inbox_items')
      .select('id')
      .eq('user_id', userB.id)
    expect(inboxSeenByA ?? []).toHaveLength(0)

    const { data: hacked, error: hackError } = await clientA
      .from('task_maps')
      .update({ title: 'hacked' })
      .eq('id', mapB.map.id)
      .select('id')
    expect(hackError).toBeNull()
    expect(hacked ?? []).toHaveLength(0)

    const mapBAfter = await fetchMap(clientB, mapB.map.id)
    expect(mapBAfter.title).toBe('B Map')

    const { error: insertTaskError } = await clientA.from('tasks').insert({
      user_id: userA.id,
      map_id: mapB.map.id,
      mex_id: 'hacked',
      title: 'Hacked',
    })
    expect(insertTaskError).not.toBeNull()
    expect(insertTaskError?.message ?? '').toMatch(/permission denied/i)
  })

  it('create_task_map creates a todo root', async () => {
    const result = await createMap(clientA, 'A Map')
    mapA = result.map
    rootA = result.rootTask

    expect(mapA.revision).toBe(0)
    expect(rootA.map_id).toBe(mapA.id)
    expect(rootA.parent_id).toBeNull()
    expect(rootA.status).toBe('todo')
    expect(rootA.title).toBe('A Map')

    const persisted = await fetchMap(clientA, mapA.id)
    expect(persisted.revision).toBe(0)
  })

  it('sync_map_structure adds a three-level tree', async () => {
    const result = await syncMap(clientA, mapA.id, 0, [
      { mexId: rootA.mex_id, parentMexId: null, title: 'Root', sortOrder: 0 },
      { mexId: 'child-1', parentMexId: rootA.mex_id, title: 'Child 1', sortOrder: 0 },
      { mexId: 'child-2', parentMexId: rootA.mex_id, title: 'Child 2', sortOrder: 1 },
      { mexId: 'grand-1', parentMexId: 'child-1', title: 'Grandchild', sortOrder: 0 },
    ])
    expect(result.revision).toBe(1)

    const tasks = await fetchTasks(clientA, mapA.id)
    expect(tasks).toHaveLength(4)

    const root = taskByMex(tasks, rootA.mex_id)
    const child1 = taskByMex(tasks, 'child-1')
    const child2 = taskByMex(tasks, 'child-2')
    const grand = taskByMex(tasks, 'grand-1')

    expect(root.parent_id).toBeNull()
    expect(child1.parent_id).toBe(root.id)
    expect(child2.parent_id).toBe(root.id)
    expect(grand.parent_id).toBe(child1.id)
    expect(child1.sort_order).toBe(0)
    expect(child2.sort_order).toBe(1)
    expect((await fetchMap(clientA, mapA.id)).revision).toBe(1)
  })

  it('sync_map_structure renames, moves and reorders nodes', async () => {
    const result = await syncMap(clientA, mapA.id, 1, [
      { mexId: rootA.mex_id, parentMexId: null, title: 'Root renamed', sortOrder: 0 },
      { mexId: 'child-1', parentMexId: rootA.mex_id, title: 'Child 1 renamed', sortOrder: 1 },
      { mexId: 'child-2', parentMexId: rootA.mex_id, title: 'Child 2 renamed', sortOrder: 0 },
      { mexId: 'grand-1', parentMexId: 'child-2', title: 'Grand renamed', sortOrder: 0 },
    ])
    expect(result.revision).toBe(2)

    const tasks = await fetchTasks(clientA, mapA.id)
    const root = taskByMex(tasks, rootA.mex_id)
    const child1 = taskByMex(tasks, 'child-1')
    const child2 = taskByMex(tasks, 'child-2')
    const grand = taskByMex(tasks, 'grand-1')

    expect(root.title).toBe('Root renamed')
    expect(child1.title).toBe('Child 1 renamed')
    expect(child1.sort_order).toBe(1)
    expect(child2.sort_order).toBe(0)
    expect(grand.parent_id).toBe(child2.id)
  })

  it('rejects stale revisions', async () => {
    const { error } = await clientA.rpc('sync_map_structure', {
      p_map_id: mapA.id,
      p_base_revision: 1,
      p_nodes: [{ mexId: rootA.mex_id, parentMexId: null, title: 'Stale', sortOrder: 0 }],
    })
    expectDbError(error, 'REVISION_CONFLICT')
    expect((await fetchMap(clientA, mapA.id)).revision).toBe(2)
  })

  it('rejects two roots', async () => {
    const { error } = await clientA.rpc('sync_map_structure', {
      p_map_id: mapA.id,
      p_base_revision: 2,
      p_nodes: [
        { mexId: rootA.mex_id, parentMexId: null, title: 'Root', sortOrder: 0 },
        { mexId: 'second-root', parentMexId: null, title: 'Second', sortOrder: 1 },
      ],
    })
    expectDbError(error, 'ROOT_COUNT')
    expect((await fetchMap(clientA, mapA.id)).revision).toBe(2)
  })

  it('rejects cycles', async () => {
    const { error } = await clientA.rpc('sync_map_structure', {
      p_map_id: mapA.id,
      p_base_revision: 2,
      p_nodes: [
        { mexId: rootA.mex_id, parentMexId: null, title: 'Root', sortOrder: 0 },
        { mexId: 'cycle-a', parentMexId: 'cycle-b', title: 'A', sortOrder: 0 },
        { mexId: 'cycle-b', parentMexId: 'cycle-a', title: 'B', sortOrder: 0 },
      ],
    })
    expectDbError(error, 'TASK_CYCLE')
    expect((await fetchMap(clientA, mapA.id)).revision).toBe(2)
  })

  it('starts sessions idempotently and switches tasks', async () => {
    const created = await createMap(clientA, 'Session Map')
    const root = created.rootTask
    await syncMap(clientA, created.map.id, 0, [
      { mexId: root.mex_id, parentMexId: null, title: 'Session Root', sortOrder: 0 },
      { mexId: 'task-2', parentMexId: root.mex_id, title: 'Task 2', sortOrder: 0 },
    ])

    const tasks = await fetchTasks(clientA, created.map.id)
    const rootTask = taskByMex(tasks, root.mex_id)
    const task2 = taskByMex(tasks, 'task-2')

    const first = await startSession(clientA, rootTask.id)
    const again = await startSession(clientA, rootTask.id)
    expect(again.id).toBe(first.id)
    expect(await fetchActiveSessions(clientA)).toHaveLength(1)

    const second = await startSession(clientA, task2.id)
    expect(second.task_id).toBe(task2.id)
    expect(second.id).not.toBe(first.id)

    const active = await fetchActiveSessions(clientA)
    expect(active).toHaveLength(1)
    expect(active[0]?.task_id).toBe(task2.id)

    const ended = await clientA.from('work_sessions').select('*').eq('id', first.id).single()
    expect(ended.error).toBeNull()
    expect((ended.data as WorkSessionRow).ended_at).not.toBeNull()

    const paused = await pauseSession(clientA, task2.id)
    expect(paused?.id).toBe(second.id)
    expect(paused?.ended_at).not.toBeNull()
    expect(await fetchActiveSessions(clientA)).toHaveLength(0)

    expect(await pauseSession(clientA)).toBeNull()
  })

  it('links task status changes to active sessions', async () => {
    const created = await createMap(clientA, 'Status Map')
    const root = created.rootTask
    await syncMap(clientA, created.map.id, 0, [
      { mexId: root.mex_id, parentMexId: null, title: 'Status Root', sortOrder: 0 },
      { mexId: 'status-leaf', parentMexId: root.mex_id, title: 'Status leaf', sortOrder: 0 },
      { mexId: 'hold-task', parentMexId: root.mex_id, title: 'Hold task', sortOrder: 1 },
    ])

    const tasks = await fetchTasks(clientA, created.map.id)
    const statusLeaf = taskByMex(tasks, 'status-leaf')
    const holdTask = taskByMex(tasks, 'hold-task')

    const session = await startSession(clientA, statusLeaf.id)
    const completed = await setStatus(clientA, statusLeaf.id, 'completed')
    expect(completed.task.status).toBe('completed')
    expect(completed.task.completed_at).not.toBeNull()
    expect(completed.activeSession).toBeNull()
    expect(completed.affectedTasks?.map((item) => item.id)).toEqual(
      expect.arrayContaining([statusLeaf.id]),
    )

    const completedSession = await clientA
      .from('work_sessions')
      .select('*')
      .eq('id', session.id)
      .single()
    expect((completedSession.data as WorkSessionRow).ended_at).not.toBeNull()

    const todo = await setStatus(clientA, statusLeaf.id, 'todo')
    expect(todo.task.status).toBe('todo')
    expect(todo.task.completed_at).toBeNull()

    const holdSession = await startSession(clientA, holdTask.id)
    const onHold = await setStatus(clientA, holdTask.id, 'on_hold')
    expect(onHold.task.status).toBe('on_hold')
    expect(onHold.activeSession).toBeNull()

    const heldSession = await clientA
      .from('work_sessions')
      .select('*')
      .eq('id', holdSession.id)
      .single()
    expect((heldSession.data as WorkSessionRow).ended_at).not.toBeNull()
  })

  it('soft-deletes tasks and keeps session history', async () => {
    const created = await createMap(clientA, 'Delete Map')
    const root = created.rootTask
    await syncMap(clientA, created.map.id, 0, [
      { mexId: root.mex_id, parentMexId: null, title: 'Delete Root', sortOrder: 0 },
      { mexId: 'doomed', parentMexId: root.mex_id, title: 'Doomed', sortOrder: 0 },
    ])

    const tasks = await fetchTasks(clientA, created.map.id)
    const doomed = taskByMex(tasks, 'doomed')
    const session = await startSession(clientA, doomed.id)

    const result = await syncMap(clientA, created.map.id, 1, [
      { mexId: root.mex_id, parentMexId: null, title: 'Delete Root', sortOrder: 0 },
    ])
    expect(result.revision).toBe(2)

    const afterTasks = await fetchTasks(clientA, created.map.id)
    const deleted = taskByMex(afterTasks, 'doomed')
    expect(deleted.deleted_at).not.toBeNull()

    const sessionAfter = await clientA
      .from('work_sessions')
      .select('*')
      .eq('id', session.id)
      .single()
    expect(sessionAfter.error).toBeNull()
    expect((sessionAfter.data as WorkSessionRow).ended_at).not.toBeNull()
    expect(await fetchActiveSessions(clientA)).toHaveLength(0)
  })

  it('converts inbox items and rejects repeats', async () => {
    const created = await createMap(clientA, 'Inbox Map')
    const root = created.rootTask
    const item1 = await insertInboxItem(clientA, userA.id, 'First item')
    const item2 = await insertInboxItem(clientA, userA.id, 'Second item')

    const { data, error } = await clientA.rpc('convert_inbox_items', {
      p_item_ids: [item1.id, item2.id],
      p_map_id: created.map.id,
      p_parent_mex_id: null,
    })
    expect(error).toBeNull()

    const result = data as ConvertResult
    expect(result.revision).toBe(1)
    expect(result.tasks).toHaveLength(2)
    const taskOne = result.tasks[0]
    const taskTwo = result.tasks[1]
    expect(taskOne).toBeDefined()
    expect(taskTwo).toBeDefined()
    expect(taskOne?.parent_id).toBe(root.id)
    expect(taskTwo?.parent_id).toBe(root.id)

    const items = await clientA
      .from('inbox_items')
      .select('*')
      .in('id', [item1.id, item2.id])
    expect(items.error).toBeNull()
    const rows = (items.data ?? []) as InboxItemRow[]
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.status).toBe('converted')
      expect(row.target_task_id).not.toBeNull()
    }

    const targetIds = new Set(rows.map((row) => row.target_task_id))
    expect(targetIds.has(taskOne?.id ?? '')).toBe(true)
    expect(targetIds.has(taskTwo?.id ?? '')).toBe(true)

    const affectedIds = new Set((result.affectedTasks ?? []).map((item) => item.id))
    expect(affectedIds.has(taskOne?.id ?? '')).toBe(true)
    expect(affectedIds.has(taskTwo?.id ?? '')).toBe(true)
    expect(affectedIds.has(root.id)).toBe(true)

    const repeat = await clientA.rpc('convert_inbox_items', {
      p_item_ids: [item1.id],
      p_map_id: created.map.id,
      p_parent_mex_id: null,
    })
    expectDbError(repeat.error, 'ITEM_NOT_PENDING')
  })

  it('deletes only ended work sessions', async () => {
    const created = await createMap(clientA, 'Delete Session Map')
    const session = await startSession(clientA, created.rootTask.id)

    const activeDelete = await clientA.rpc('delete_work_session', { p_session_id: session.id })
    expectDbError(activeDelete.error, 'SESSION_ACTIVE')

    const paused = await pauseSession(clientA, created.rootTask.id)
    expect(paused).not.toBeNull()

    const endedDelete = await clientA.rpc('delete_work_session', { p_session_id: session.id })
    expect(endedDelete.error).toBeNull()

    const gone = await clientA
      .from('work_sessions')
      .select('*')
      .eq('id', session.id)
      .maybeSingle()
    expect(gone.error).toBeNull()
    expect(gone.data).toBeNull()
  })

  it('enforces column-level update grants', async () => {
    const renamed = await clientA
      .from('task_maps')
      .update({ title: 'A Map renamed' })
      .eq('id', mapA.id)
      .select('*')
      .single()
    expect(renamed.error).toBeNull()
    expect((renamed.data as TaskMapRow).title).toBe('A Map renamed')

    const revisionBefore = (await fetchMap(clientA, mapA.id)).revision
    const badMapUpdate = await clientA
      .from('task_maps')
      .update({ revision: 99 })
      .eq('id', mapA.id)
      .select('*')
    expect(badMapUpdate.error).not.toBeNull()
    expect((await fetchMap(clientA, mapA.id)).revision).toBe(revisionBefore)

    const timezone = await clientA
      .from('user_settings')
      .update({ timezone: 'UTC' })
      .eq('id', userA.id)
      .select('*')
      .single()
    expect(timezone.error).toBeNull()
    expect((timezone.data as { timezone: string }).timezone).toBe('UTC')

    const badSettingsUpdate = await clientA
      .from('user_settings')
      .update({ id: randomUUID() })
      .eq('id', userA.id)
      .select('*')
    expect(badSettingsUpdate.error).not.toBeNull()

    const settings = await clientA.from('user_settings').select('*').eq('id', userA.id).single()
    expect((settings.data as { timezone: string }).timezone).toBe('UTC')
  })

  it('allows direct inbox CRUD', async () => {
    const created = await insertInboxItem(clientA, userA.id, 'CRUD item')
    const updated = await clientA
      .from('inbox_items')
      .update({ content: 'CRUD updated' })
      .eq('id', created.id)
      .select('*')
      .single()
    expect(updated.error).toBeNull()
    expect((updated.data as InboxItemRow).content).toBe('CRUD updated')

    const deleted = await clientA.from('inbox_items').delete().eq('id', created.id).select('id')
    expect(deleted.error).toBeNull()
    expect(deleted.data ?? []).toHaveLength(1)

    const gone = await clientA.from('inbox_items').select('*').eq('id', created.id).maybeSingle()
    expect(gone.data).toBeNull()
  })
})

describe('derived container status', () => {
  let map: TaskMapRow
  let root: TaskRow
  let n3: TaskRow
  let n31: TaskRow
  let n32: TaskRow
  let n4: TaskRow
  let n41: TaskRow

  function tree(n33Parent: string | null, includeN33: boolean): SyncNode[] {
    const nodes: SyncNode[] = [
      { mexId: root.mex_id, parentMexId: null, title: 'Root', sortOrder: 0 },
      { mexId: 'n3', parentMexId: root.mex_id, title: '3', sortOrder: 0 },
      { mexId: 'n31', parentMexId: 'n3', title: '3.1', sortOrder: 0 },
      { mexId: 'n32', parentMexId: 'n3', title: '3.2', sortOrder: 1 },
      { mexId: 'n4', parentMexId: root.mex_id, title: '4', sortOrder: 1 },
      { mexId: 'n41', parentMexId: 'n4', title: '4.1', sortOrder: 0 },
    ]
    if (includeN33) {
      nodes.push({ mexId: 'n33', parentMexId: n33Parent, title: '3.3', sortOrder: 2 })
    }
    return nodes
  }

  beforeAll(async () => {
    const created = await createMap(clientA, 'Derived Status Map')
    map = created.map
    root = created.rootTask

    await syncMap(clientA, map.id, 0, [
      { mexId: root.mex_id, parentMexId: null, title: 'Root', sortOrder: 0 },
      { mexId: 'n3', parentMexId: root.mex_id, title: '3', sortOrder: 0 },
      { mexId: 'n31', parentMexId: 'n3', title: '3.1', sortOrder: 0 },
      { mexId: 'n32', parentMexId: 'n3', title: '3.2', sortOrder: 1 },
      { mexId: 'n4', parentMexId: root.mex_id, title: '4', sortOrder: 1 },
      { mexId: 'n41', parentMexId: 'n4', title: '4.1', sortOrder: 0 },
    ])

    const tasks = await fetchTasks(clientA, map.id)
    root = taskByMex(tasks, root.mex_id)
    n3 = taskByMex(tasks, 'n3')
    n31 = taskByMex(tasks, 'n31')
    n32 = taskByMex(tasks, 'n32')
    n4 = taskByMex(tasks, 'n4')
    n41 = taskByMex(tasks, 'n41')
  })

  it('derives partial and full completion', async () => {
    const partial = await setStatus(clientA, n31.id, 'completed')
    expect(partial.affectedTasks?.map((item) => item.id)).toEqual(
      expect.arrayContaining([n31.id, n3.id, root.id]),
    )

    let tasks = await fetchTasks(clientA, map.id)
    expect(taskByMex(tasks, 'n3').status).toBe('in_progress')
    expect(taskByMex(tasks, 'n3').completed_at).toBeNull()

    const full = await setStatus(clientA, n32.id, 'completed')
    expect(full.affectedTasks?.map((item) => item.id)).toEqual(
      expect.arrayContaining([n32.id, n3.id, root.id]),
    )

    tasks = await fetchTasks(clientA, map.id)
    const n3Now = taskByMex(tasks, 'n3')
    expect(n3Now.status).toBe('completed')
    expect(n3Now.completed_at).not.toBeNull()
    expect(taskByMex(tasks, root.mex_id).status).toBe('in_progress')
  })

  it('reopens a completed container when a todo child is added', async () => {
    const before = taskByMex(await fetchTasks(clientA, map.id), 'n3')
    expect(before.status).toBe('completed')

    const result = await syncMap(clientA, map.id, 1, tree('n3', true))
    expect(result.revision).toBe(2)
    expect(
      result.affectedTasks?.some((item) => item.id === n3.id && item.status === 'in_progress'),
    ).toBe(true)

    const after = taskByMex(await fetchTasks(clientA, map.id), 'n3')
    expect(after.status).toBe('in_progress')
    expect(after.completed_at).toBeNull()
  })

  it('recalculates old and new parent chains when a child moves', async () => {
    await setStatus(clientA, n41.id, 'completed')
    let tasks = await fetchTasks(clientA, map.id)
    expect(taskByMex(tasks, 'n4').status).toBe('completed')

    const result = await syncMap(clientA, map.id, 2, tree('n4', true))
    expect(result.revision).toBe(3)
    const affectedIds = new Set((result.affectedTasks ?? []).map((item) => item.id))
    expect(affectedIds.has(n3.id)).toBe(true)
    expect(affectedIds.has(n4.id)).toBe(true)

    tasks = await fetchTasks(clientA, map.id)
    const n3Now = taskByMex(tasks, 'n3')
    const n4Now = taskByMex(tasks, 'n4')
    expect(n3Now.status).toBe('completed')
    expect(n3Now.completed_at).not.toBeNull()
    expect(n4Now.status).toBe('in_progress')
    expect(n4Now.completed_at).toBeNull()
    expect(taskByMex(tasks, root.mex_id).status).toBe('in_progress')
  })

  it('derives container status from its own active session', async () => {
    const started = await startSessionResult(clientA, n3.id)
    expect(started.session?.task_id).toBe(n3.id)
    expect(
      started.affectedTasks?.some((item) => item.id === n3.id && item.status === 'in_progress'),
    ).toBe(true)

    let tasks = await fetchTasks(clientA, map.id)
    expect(taskByMex(tasks, 'n3').status).toBe('in_progress')
    expect(taskByMex(tasks, 'n3').completed_at).toBeNull()

    const paused = await pauseSessionResult(clientA, n3.id)
    expect(paused.session?.ended_at).not.toBeNull()
    expect(
      paused.affectedTasks?.some((item) => item.id === n3.id && item.status === 'completed'),
    ).toBe(true)
    expect(paused.affectedTasks?.some((item) => item.id === root.id)).toBe(true)

    tasks = await fetchTasks(clientA, map.id)
    const n3Now = taskByMex(tasks, 'n3')
    expect(n3Now.status).toBe('completed')
    expect(n3Now.completed_at).not.toBeNull()
  })

  it('rejects manual status changes on containers', async () => {
    const { error } = await clientA.rpc('set_task_status', {
      p_task_id: n3.id,
      p_status: 'completed',
    })
    expectDbError(error, 'TASK_HAS_CHILDREN')

    const tasks = await fetchTasks(clientA, map.id)
    expect(taskByMex(tasks, 'n3').status).toBe('completed')
  })

  it('keeps derived invariants after a full map recompute', async () => {
    const before = taskByMex(await fetchTasks(clientA, map.id), 'n3')
    const result = await syncMap(clientA, map.id, 3, tree('n4', true))
    expect(result.revision).toBe(4)
    expect(result.affectedTasks ?? []).toHaveLength(0)

    const afterTasks = await fetchTasks(clientA, map.id)
    const n3After = taskByMex(afterTasks, 'n3')
    expect(n3After.status).toBe('completed')
    expect(n3After.completed_at).toBe(before.completed_at)
    expect(taskByMex(afterTasks, 'n4').status).toBe('in_progress')
    expect(taskByMex(afterTasks, root.mex_id).status).toBe('in_progress')
  })
})
describe('pause semantics', () => {
  it('pauses a leaf into on_hold and restarts as in_progress', async () => {
    const created = await createMap(clientA, 'Pause Leaf Map')
    const root = created.rootTask
    await syncMap(clientA, created.map.id, 0, [
      { mexId: root.mex_id, parentMexId: null, title: 'Root', sortOrder: 0 },
      { mexId: 'leaf', parentMexId: root.mex_id, title: 'Leaf', sortOrder: 0 },
    ])

    const tasks = await fetchTasks(clientA, created.map.id)
    const leaf = taskByMex(tasks, 'leaf')
    const rootTask = taskByMex(tasks, root.mex_id)

    await startSession(clientA, leaf.id)
    let leafNow = taskByMex(await fetchTasks(clientA, created.map.id), 'leaf')
    expect(leafNow.status).toBe('in_progress')

    const paused = await pauseSessionResult(clientA, leaf.id)
    expect(paused.session?.ended_at).not.toBeNull()
    expect(
      paused.affectedTasks?.some((item) => item.id === leaf.id && item.status === 'on_hold'),
    ).toBe(true)
    expect(paused.affectedTasks?.some((item) => item.id === rootTask.id)).toBe(true)

    leafNow = taskByMex(await fetchTasks(clientA, created.map.id), 'leaf')
    expect(leafNow.status).toBe('on_hold')
    expect(leafNow.completed_at).toBeNull()
    expect(await fetchActiveSessions(clientA)).toHaveLength(0)

    await startSession(clientA, leaf.id)
    leafNow = taskByMex(await fetchTasks(clientA, created.map.id), 'leaf')
    expect(leafNow.status).toBe('in_progress')
    expect(leafNow.completed_at).toBeNull()

    await pauseSession(clientA, leaf.id)
  })

  it('does not force on_hold on a paused container', async () => {
    const created = await createMap(clientA, 'Pause Container Map')
    const root = created.rootTask
    await syncMap(clientA, created.map.id, 0, [
      { mexId: root.mex_id, parentMexId: null, title: 'Root', sortOrder: 0 },
      { mexId: 'child-a', parentMexId: root.mex_id, title: 'A', sortOrder: 0 },
      { mexId: 'child-b', parentMexId: root.mex_id, title: 'B', sortOrder: 1 },
    ])

    const tasks = await fetchTasks(clientA, created.map.id)
    const rootTask = taskByMex(tasks, root.mex_id)

    await startSession(clientA, rootTask.id)
    let rootNow = taskByMex(await fetchTasks(clientA, created.map.id), root.mex_id)
    expect(rootNow.status).toBe('in_progress')

    const paused = await pauseSessionResult(clientA, rootTask.id)
    expect(paused.session?.ended_at).not.toBeNull()
    expect(
      paused.affectedTasks?.some((item) => item.id === rootTask.id && item.status === 'todo'),
    ).toBe(true)

    rootNow = taskByMex(await fetchTasks(clientA, created.map.id), root.mex_id)
    expect(rootNow.status).toBe('todo')
    expect(rootNow.status).not.toBe('on_hold')
    expect(rootNow.completed_at).toBeNull()

    const idle = await pauseSessionResult(clientA)
    expect(idle.session).toBeNull()
    expect(idle.affectedTasks ?? []).toHaveLength(0)
  })
})
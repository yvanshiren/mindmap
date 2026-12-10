import { randomUUID } from 'node:crypto'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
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

interface InboxItemRow {
  id: string
  user_id: string
  content: string
  status: string
  target_task_id: string | null
}

interface NewMapResult {
  map: TaskMapRow
  rootTask: TaskRow
  item: InboxItemRow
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

async function fetchInboxItem(client: SupabaseClient, id: string): Promise<InboxItemRow> {
  const { data, error } = await client.from('inbox_items').select('*').eq('id', id).single()
  if (error || !data) {
    throw new Error(`读取 inbox_items 失败：${error?.message ?? '无数据'}`)
  }
  return data as InboxItemRow
}

async function convertToNewMap(
  client: SupabaseClient,
  itemId: string,
): Promise<NewMapResult> {
  const { data, error } = await client.rpc('convert_inbox_item_to_new_map', {
    p_item_id: itemId,
  })
  if (error) {
    throw new Error(`convert_inbox_item_to_new_map 失败：${error.message}`)
  }
  return data as NewMapResult
}

let admin: SupabaseClient
let userA: TestUser
let userB: TestUser
let clientA: SupabaseClient
let clientB: SupabaseClient
let anonClient: SupabaseClient

beforeAll(async () => {
  const env = loadTestEnv()
  admin = createAdminClient()
  userA = await createTestUser(admin, 'new-map-a')
  userB = await createTestUser(admin, 'new-map-b')
  clientA = await signInUser(env.url, env.anonKey, userA.email, userA.password)
  clientB = await signInUser(env.url, env.anonKey, userB.email, userB.password)
  anonClient = createClient(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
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

describe('convert_inbox_item_to_new_map', () => {
  it('creates a map and root task and marks the item converted', async () => {
    const content = 'Ship the new onboarding flow'
    const item = await insertInboxItem(clientA, userA.id, content)

    const result = await convertToNewMap(clientA, item.id)

    expect(result.map.user_id).toBe(userA.id)
    expect(result.map.title).toBe(content)
    expect(result.rootTask.map_id).toBe(result.map.id)
    expect(result.rootTask.user_id).toBe(userA.id)
    expect(result.rootTask.parent_id).toBeNull()
    expect(result.rootTask.title).toBe(content)
    expect(result.rootTask.status).toBe('todo')
    expect(result.rootTask.completed_at).toBeNull()
    expect(result.rootTask.mex_id).toBeTruthy()
    expect(result.item.status).toBe('converted')
    expect(result.item.target_task_id).toBe(result.rootTask.id)

    const tasks = await clientA
      .from('tasks')
      .select('*')
      .eq('map_id', result.map.id)
      .is('deleted_at', null)
    expect(tasks.error).toBeNull()
    const activeTasks = (tasks.data ?? []) as TaskRow[]
    expect(activeTasks).toHaveLength(1)
    expect(activeTasks[0]?.id).toBe(result.rootTask.id)

    const persisted = await fetchInboxItem(clientA, item.id)
    expect(persisted.status).toBe('converted')
    expect(persisted.target_task_id).toBe(result.rootTask.id)
  })

  it('truncates the map title to 200 while keeping the full root title', async () => {
    const content = 'a'.repeat(250)
    const item = await insertInboxItem(clientA, userA.id, content)

    const result = await convertToNewMap(clientA, item.id)

    expect(result.map.title).toHaveLength(200)
    expect(result.map.title).toBe('a'.repeat(200))
    expect(result.rootTask.title).toBe(content)
    expect(result.rootTask.title).toHaveLength(250)
  })

  it('rejects converting the same item twice', async () => {
    const item = await insertInboxItem(clientA, userA.id, 'Only once')
    await convertToNewMap(clientA, item.id)

    const mapsBefore = await clientA
      .from('task_maps')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userA.id)

    const { data, error } = await clientA.rpc('convert_inbox_item_to_new_map', {
      p_item_id: item.id,
    })

    expect(data).toBeNull()
    expect(error).not.toBeNull()
    expect(error?.message ?? '').toContain('ITEM_NOT_PENDING')

    const mapsAfter = await clientA
      .from('task_maps')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userA.id)
    expect(mapsAfter.count).toBe(mapsBefore.count)
  })

  it('does not convert another user\'s item and leaks nothing', async () => {
    const content = 'Belongs to B'
    const item = await insertInboxItem(clientB, userB.id, content)

    const mapsBefore = await clientA
      .from('task_maps')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userA.id)

    const { data, error } = await clientA.rpc('convert_inbox_item_to_new_map', {
      p_item_id: item.id,
    })

    expect(data).toBeNull()
    expect(error).not.toBeNull()
    expect(error?.message ?? '').toContain('ITEM_NOT_FOUND')

    const persisted = await fetchInboxItem(clientB, item.id)
    expect(persisted.status).toBe('pending')
    expect(persisted.target_task_id).toBeNull()

    const mapsAfter = await clientA
      .from('task_maps')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userA.id)
    expect(mapsAfter.count).toBe(mapsBefore.count)

    const mapsWithLeakedTitle = await clientA
      .from('task_maps')
      .select('id')
      .eq('title', content)
    expect(mapsWithLeakedTitle.error).toBeNull()
    expect(mapsWithLeakedTitle.data ?? []).toHaveLength(0)
  })

  it('rejects unauthenticated clients without creating data', async () => {
    const { data, error } = await anonClient.rpc('convert_inbox_item_to_new_map', {
      p_item_id: randomUUID(),
    })

    expect(data).toBeNull()
    expect(error).not.toBeNull()
    // 迁移按既有风格把 execute 从 public/anon 撤销并只授予 authenticated，
    // 因此未认证请求在进入函数体之前就会被 PostgREST 拒绝；
    // 若未来改为允许 anon 进入，函数体同样会抛 NOT_AUTHENTICATED。
    expect(error?.message ?? '').toMatch(/NOT_AUTHENTICATED|permission denied/i)
  })
})

import { randomBytes } from 'node:crypto'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import {
  assertTestEmail,
  loadTestEnv as loadGuardedTestEnv,
  TEST_EMAIL_PREFIX,
  type TestEnv,
} from '../../scripts/test-guard'

export type { TestEnv }

export interface TestUser {
  id: string
  email: string
  password: string
}

export function loadTestEnv(): TestEnv {
  return loadGuardedTestEnv()
}

export function createAdminClient(): SupabaseClient {
  const env = loadTestEnv()
  return createClient(env.url, env.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })
}

export async function createTestUser(admin: SupabaseClient, label: string): Promise<TestUser> {
  const email = `${TEST_EMAIL_PREFIX}${Date.now()}-${label}@example.com`
  assertTestEmail(email)
  const password = randomBytes(24).toString('base64url')

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })

  if (error) {
    throw new Error(`创建测试用户失败（${label}）：${error.message}`)
  }
  if (!data.user) {
    throw new Error(`创建测试用户失败（${label}）：未返回用户。`)
  }

  return { id: data.user.id, email, password }
}

export async function signInUser(
  url: string,
  anonKey: string,
  email: string,
  password: string,
): Promise<SupabaseClient> {
  assertTestEmail(email)
  const client = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) {
    throw new Error(`测试用户登录失败：${error.message}`)
  }
  if (!data.user) {
    throw new Error('测试用户登录失败：未返回用户。')
  }

  return client
}

export async function deleteTestUser(admin: SupabaseClient, id: string): Promise<void> {
  const { error } = await admin.auth.admin.deleteUser(id)
  if (error) {
    throw new Error(`删除测试用户失败：${error.message}`)
  }
}

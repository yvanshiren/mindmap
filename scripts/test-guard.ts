import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const TEST_PROJECT_REF = 'hfyhpdwtxkafrdupwnex'
export const TEST_EMAIL_PREFIX = 'itest+'
export const TEST_ENV_FILE = '.env.test.local'

export interface TestEnv {
  url: string
  anonKey: string
  serviceRoleKey: string
}

function parseEnvFile(contents: string): Record<string, string> {
  const values: Record<string, string> = {}

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('#')) {
      continue
    }

    const separator = line.indexOf('=')
    if (separator <= 0) {
      continue
    }

    const key = line.slice(0, separator).trim()
    let value = line.slice(separator + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    values[key] = value
  }

  return values
}

export function loadTestEnv(): TestEnv {
  const envPath = resolve(process.cwd(), TEST_ENV_FILE)
  let contents: string

  try {
    contents = readFileSync(envPath, 'utf8')
  } catch {
    throw new Error(
      `缺少 ${TEST_ENV_FILE}。请在项目根目录创建该文件，并设置 SUPABASE_URL、SUPABASE_ANON_KEY、SUPABASE_SERVICE_ROLE_KEY。`,
    )
  }

  const values = parseEnvFile(contents)
  const url = values.SUPABASE_URL ?? ''
  const anonKey = values.SUPABASE_ANON_KEY ?? ''
  const serviceRoleKey = values.SUPABASE_SERVICE_ROLE_KEY ?? ''
  const missing = [
    ['SUPABASE_URL', url],
    ['SUPABASE_ANON_KEY', anonKey],
    ['SUPABASE_SERVICE_ROLE_KEY', serviceRoleKey],
  ]
    .filter(([, value]) => value.length === 0)
    .map(([key]) => key)

  if (missing.length > 0) {
    throw new Error(`${TEST_ENV_FILE} 缺少变量：${missing.join(', ')}。`)
  }

  if (!url.includes(TEST_PROJECT_REF)) {
    throw new Error(`SUPABASE_URL 必须指向测试项目 ${TEST_PROJECT_REF}，拒绝运行。`)
  }

  return { url, anonKey, serviceRoleKey }
}

export function assertTestEmail(email: string): void {
  if (!email.startsWith(TEST_EMAIL_PREFIX)) {
    throw new Error(`拒绝操作非测试邮箱：邮箱必须以 ${TEST_EMAIL_PREFIX} 开头。`)
  }
}

// 本测试套件不提供 truncate/reset；清理只通过删除 itest+ 用户级联完成。

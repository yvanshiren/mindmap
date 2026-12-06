import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('地图布局', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。布局 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-layout-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const mapTitle = `Layout ${Date.now()}`

  test.beforeAll(async () => {
    const env = loadTestEnv()
    admin = createClient(env.url, env.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    if (error || !data.user) {
      throw new Error(`创建布局 E2E 用户失败：${error?.message ?? '未返回用户'}`)
    }
    userId = data.user.id
  })

  test.afterAll(async () => {
    if (!admin || !userId) {
      return
    }

    const { error } = await admin.auth.admin.deleteUser(userId)
    expect(error).toBeNull()
  })

  async function readLayout(): Promise<string | undefined> {
    const { data, error } = await admin
      .from('task_maps')
      .select('layout')
      .eq('user_id', userId)
      .eq('title', mapTitle)
      .maybeSingle()
    if (error) {
      throw new Error(`读取布局失败：${error.message}`)
    }
    return data?.layout
  }

  test('默认右侧并在刷新后保持用户选择', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByPlaceholder('例如：工作').fill(mapTitle)
    await page.getByRole('button', { name: '创建', exact: true }).click()

    let canvas = page.getByTestId('mindmap-canvas')
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible()
    await expect(canvas).toHaveAttribute('data-direction', 'right')

    const layoutControl = page.getByTestId('layout-control')
    await layoutControl.getByRole('button', { name: '左侧' }).click()
    await expect(canvas).toHaveAttribute('data-direction', 'left')
    await expect.poll(readLayout).toBe('left')

    await page.reload()
    await page.waitForURL('**/workspace')
    canvas = page.getByTestId('mindmap-canvas')
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible()
    await expect(canvas).toHaveAttribute('data-direction', 'left')

    await page.getByTestId('layout-control').getByRole('button', { name: '右侧' }).click()
    await expect(canvas).toHaveAttribute('data-direction', 'right')
    await expect.poll(readLayout).toBe('right')

    await page.reload()
    await page.waitForURL('**/workspace')
    canvas = page.getByTestId('mindmap-canvas')
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible()
    await expect(canvas).toHaveAttribute('data-direction', 'right')
  })
})

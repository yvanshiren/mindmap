import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'
import { deleteTestUserWithRetry } from './helpers'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('加载状态', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。加载状态 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-loading-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const mapTitle = `Loading ${Date.now()}`

  test.beforeAll(async () => {
    const env = loadTestEnv()
    admin = createClient(env.url, env.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    if (error || !data.user) {
      throw new Error(`创建加载状态 E2E 用户失败：${error?.message ?? '未返回用户'}`)
    }
    userId = data.user.id
  })

  test.afterAll(async () => {
    if (!admin || !userId) return
    await deleteTestUserWithRetry(admin, userId)
  })

  test('首次加载任务树显示画布加载图标，切换节点时耗时显示加载图标而非 <1 分钟', async ({
    page,
  }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByPlaceholder('例如：工作').fill(mapTitle)
    await page.getByRole('button', { name: '创建', exact: true }).click()

    const canvas = page.getByTestId('mindmap-canvas')
    const root = canvas.locator('.me-tpc[data-nodeid]').first()
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible({ timeout: 20_000 })

    // Selecting a node fetches its work sessions asynchronously; while that is
    // pending the duration cards must show loading indicators, not "<1 分钟".
    let delaySessions = true
    await page.route('**/rest/v1/work_sessions*', async (route) => {
      if (
        delaySessions &&
        route.request().method() === 'GET' &&
        route.request().url().includes('task_id=in.')
      ) {
        delaySessions = false
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 900))
      }
      await route.continue()
    })

    await root.click()
    await expect(page.getByTestId('task-detail-title')).toHaveText(mapTitle)
    const selfDuration = page.getByTestId('self-duration')
    const subtreeDuration = page.getByTestId('subtree-duration')
    await expect(page.getByTestId('self-duration-loading')).toBeVisible()
    await expect(page.getByTestId('subtree-duration-loading')).toBeVisible()
    await expect(selfDuration).toHaveAttribute('data-loading', 'true')
    await expect(selfDuration).not.toContainText('<1')
    await expect(subtreeDuration).not.toContainText('<1')

    await expect(selfDuration).toHaveAttribute('data-ms', '0', { timeout: 10_000 })
    await expect(selfDuration).toContainText('<1 分钟')
    await expect(subtreeDuration).toContainText('<1 分钟')
    await expect(page.getByTestId('self-duration-loading')).toHaveCount(0)
    await expect(page.getByTestId('subtree-duration-loading')).toHaveCount(0)

    await page.unroute('**/rest/v1/work_sessions*')

    // A fresh page load fetches tasks asynchronously; the canvas shows a
    // loading indicator until the tree has rendered.
    let delayTasks = true
    await page.route('**/rest/v1/tasks*', async (route) => {
      if (delayTasks && route.request().method() === 'GET') {
        delayTasks = false
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 900))
      }
      await route.continue()
    })

    await page.reload()
    const canvasLoading = page.getByTestId('canvas-loading')
    await expect(canvasLoading).toBeVisible({ timeout: 5_000 })
    await expect(canvasLoading.locator('.canvas-spinner')).toBeVisible()

    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(canvasLoading).toHaveCount(0)
    await expect(page.getByTestId('save-status')).toBeVisible()
    await page.unroute('**/rest/v1/tasks*')
  })
})

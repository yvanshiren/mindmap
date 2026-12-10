import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'
import { deleteTestUserWithRetry, selectTaskStatus } from './helpers'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('工作记录', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。工作记录 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-sessions-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const mapTitle = `P4 ${Date.now()}`
  const childTitle = `Child ${Date.now()}`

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
      throw new Error(`创建会话 E2E 用户失败：${error?.message ?? '未返回用户'}`)
    }
    userId = data.user.id
  })

  test.afterAll(async () => {
    if (!admin || !userId) {
      return
    }
    await deleteTestUserWithRetry(admin, userId)
  })

  async function loadDatabaseState() {
    const mapResult = await admin
      .from('task_maps')
      .select('id')
      .eq('user_id', userId)
      .eq('title', mapTitle)
      .single()
    if (mapResult.error || !mapResult.data) {
      throw new Error(`读取测试地图失败：${mapResult.error?.message ?? '未找到地图'}`)
    }

    const taskResult = await admin
      .from('tasks')
      .select('id,title,parent_id,status,completed_at,deleted_at')
      .eq('map_id', mapResult.data.id)
    if (taskResult.error) {
      throw new Error(`读取测试任务失败：${taskResult.error.message}`)
    }

    const sessionResult = await admin
      .from('work_sessions')
      .select('id,task_id,started_at,ended_at')
      .eq('user_id', userId)
      .order('started_at', { ascending: true })
    if (sessionResult.error) {
      throw new Error(`读取测试工作记录失败：${sessionResult.error.message}`)
    }

    return {
      tasks: taskResult.data ?? [],
      sessions: sessionResult.data ?? [],
    }
  }

  test('开始暂停、切换任务、刷新恢复与完成状态联动', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByPlaceholder('例如：工作').fill(mapTitle)
    await page.getByRole('button', { name: '创建', exact: true }).click()

    let canvas = page.getByTestId('mindmap-canvas')
    // The detail panel is an overlay now, so a node can be partially covered.
    // Click its visible left edge rather than the possibly covered center.
    const clickTopicEdge = async (title: string) => {
      const topic = page
        .getByTestId('mindmap-canvas')
        .locator('.me-tpc')
        .filter({ hasText: title })
        .first()
      const box = await topic.boundingBox()
      await topic.click({
        position: { x: 10, y: Math.max(1, Math.round((box?.height ?? 34) / 2)) },
      })
    }
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible({ timeout: 20_000 })
    await canvas.locator('.me-tpc').filter({ hasText: mapTitle }).first().click()
    await expect(page.getByTestId('task-detail-title')).toHaveText(mapTitle)

    const startPause = page.getByTestId('start-pause-button')
    await startPause.click()
    await expect(startPause).toHaveText('暂停')
    await expect(page.getByTestId('active-badge')).toHaveText('记录中')
    await page.waitForTimeout(1_100)
    await startPause.click()
    await expect(startPause).toHaveText('开始')
    await expect(page.getByTestId('session-row')).toHaveCount(1)

    const total = page.getByTestId('self-duration')
    expect(Number(await total.getAttribute('data-ms'))).toBeGreaterThan(0)

    await startPause.click()
    await expect(startPause).toHaveText('暂停')
    await expect(page.getByTestId('session-row')).toHaveCount(2)

    await canvas.locator('.me-tpc').filter({ hasText: mapTitle }).first().click()
    await page.keyboard.press('Tab')
    const editor = page.locator('#input-box')
    await expect(editor).toBeVisible()
    await editor.fill(childTitle)
    await editor.press('Enter')
    await expect(canvas.getByText(childTitle, { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('save-status')).toHaveText('已保存', { timeout: 15_000 })

    await clickTopicEdge(childTitle)
    await expect(page.getByTestId('task-detail-title')).toHaveText(childTitle)
    await expect(startPause).toHaveText('开始')
    await startPause.click()
    await expect(startPause).toHaveText('暂停')
    await expect(page.getByTestId('active-badge')).toHaveText('记录中')

    const switched = await loadDatabaseState()
    const child = switched.tasks.find((task) => task.title === childTitle)
    expect(child).toBeDefined()
    const activeAfterSwitch = switched.sessions.filter((session) => session.ended_at === null)
    expect(activeAfterSwitch).toHaveLength(1)
    expect(activeAfterSwitch[0]?.task_id).toBe(child?.id)

    await page.reload()
    await page.waitForURL('**/workspace')
    canvas = page.getByTestId('mindmap-canvas')
    await expect(canvas.getByText(childTitle, { exact: true })).toBeVisible()
    await clickTopicEdge(childTitle)
    await expect(page.getByTestId('active-badge')).toHaveText('记录中')
    await expect(page.getByTestId('start-pause-button')).toHaveText('暂停')

    await selectTaskStatus(page, '已完成')
    await expect(page.getByTestId('active-badge')).toHaveCount(0)
    await expect(page.getByTestId('start-pause-button')).toHaveText('开始')

    const completed = await loadDatabaseState()
    const completedChild = completed.tasks.find((task) => task.title === childTitle)
    expect(completedChild?.status).toBe('completed')
    expect(completedChild?.completed_at).not.toBeNull()
    expect(completed.sessions.filter((session) => session.ended_at === null)).toHaveLength(0)
  })
})

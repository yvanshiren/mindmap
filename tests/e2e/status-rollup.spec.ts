import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'
import { deleteTestUserWithRetry, selectTaskStatus } from './helpers'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('父子状态滚动', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。状态滚动 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-rollup-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const stamp = Date.now()
  const rootTitle = `3 ${stamp}`
  const child1Title = `3.1 ${stamp}`
  const child2Title = `3.2 ${stamp}`
  const child3Title = `3.3 ${stamp}`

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
      throw new Error(`创建状态滚动 E2E 用户失败：${error?.message ?? '未返回用户'}`)
    }
    userId = data.user.id
  })

  test.afterAll(async () => {
    if (!admin || !userId) {
      return
    }
    await deleteTestUserWithRetry(admin, userId)
  })

  test('容器状态、进度与子树耗时随子任务变化', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByPlaceholder('例如：工作').fill(rootTitle)
    await page.getByRole('button', { name: '创建', exact: true }).click()

    const canvas = page.getByTestId('mindmap-canvas')
    const saveStatus = page.getByTestId('save-status')
    // The detail panel is an overlay now, so child nodes can be partially
    // covered. Click the visible left edge rather than the covered center.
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
    await expect(canvas.getByText(rootTitle, { exact: true })).toBeVisible()

    const createChild = async (childTitle: string) => {
      await canvas.locator('.me-tpc').filter({ hasText: rootTitle }).first().click()
      await canvas.locator('.map-container').focus()
      await page.keyboard.press('Tab')
      const editor = page.locator('#input-box')
      await expect(editor).toBeVisible()
      await editor.fill(childTitle)
      await editor.press('Enter')
      await expect(canvas.getByText(childTitle, { exact: true })).toBeVisible()
      await expect(saveStatus).toHaveText('保存中')
      await expect(saveStatus).toHaveText('已保存', { timeout: 15_000 })
    }

    const completeLeaf = async (title: string) => {
      await clickTopicEdge(title)
      await expect(page.getByTestId('task-detail-title')).toHaveText(title)
      await selectTaskStatus(page, '已完成')
    }

    const selectRoot = async () => {
      await canvas.locator('.me-tpc').filter({ hasText: rootTitle }).first().click()
      await expect(page.getByTestId('task-detail-title')).toHaveText(rootTitle)
    }

    await createChild(child1Title)
    await createChild(child2Title)

    await completeLeaf(child1Title)
    await selectRoot()
    await expect(page.getByTestId('container-status')).toHaveText('进行中')
    await expect(page.getByTestId('child-progress')).toHaveText('1/2')

    await completeLeaf(child2Title)
    await selectRoot()
    await expect(page.getByTestId('container-status')).toHaveText('已完成')
    await expect(page.getByTestId('child-progress')).toHaveText('2/2')

    await createChild(child3Title)
    await selectRoot()
    await expect(page.getByTestId('container-status')).toHaveText('进行中')
    await expect(page.getByTestId('child-progress')).toHaveText('2/3')

    await clickTopicEdge(child1Title)
    await expect(page.getByTestId('task-detail-title')).toHaveText(child1Title)
    const startPause = page.getByTestId('start-pause-button')
    await startPause.click()
    await expect(startPause).toHaveText('暂停')
    await page.waitForTimeout(1_100)
    await startPause.click()
    await expect(startPause).toHaveText('开始')
    await expect(page.getByTestId('session-row')).toHaveCount(1)

    await selectRoot()
    await expect(page.getByTestId('session-row')).toHaveCount(0)
    await expect(page.getByTestId('self-duration')).toHaveAttribute('data-ms', '0')
    await expect
      .poll(async () => Number(await page.getByTestId('subtree-duration').getAttribute('data-ms')))
      .toBeGreaterThan(0)

    await clickTopicEdge(child1Title)
    await page.keyboard.press('Delete')
    const confirmDialog = page.locator('.el-dialog').filter({ hasText: '删除任务' })
    await expect(confirmDialog).toBeVisible()
    await confirmDialog.getByRole('button', { name: '删除', exact: true }).click()
    await expect(canvas.getByText(child1Title, { exact: true })).toHaveCount(0)
    await expect(saveStatus).toHaveText('保存中')
    await expect(saveStatus).toHaveText('已保存', { timeout: 15_000 })

    await selectRoot()
    await expect(page.getByTestId('container-status')).toHaveText('进行中')
    await expect(page.getByTestId('child-progress')).toHaveText('1/2')
  })
})

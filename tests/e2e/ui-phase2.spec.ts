import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'
import { deleteTestUserWithRetry, selectTaskStatus } from './helpers'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('Phase 2 UI', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。Phase 2 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-ui-phase2-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const stamp = Date.now()
  const longTitle = `Phase2 ${stamp} 这是一个用于验证详情标题两行截断和全文提示的很长任务名称。`.repeat(3)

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
      throw new Error(`创建 Phase 2 E2E 用户失败：${error?.message ?? '未返回用户'}`)
    }
    userId = data.user.id
  })

  test.afterAll(async () => {
    if (!admin || !userId) return
    await deleteTestUserWithRetry(admin, userId)
  })

  test('状态色环、暂停语义、两行详情和双击光标', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByPlaceholder('例如：工作').fill(longTitle)
    await page.getByRole('button', { name: '创建', exact: true }).click()

    const canvas = page.getByTestId('mindmap-canvas')
    const topic = canvas.locator('.me-tpc[data-nodeid]').first()
    const expectRing = async (rgb: string) => {
      await expect
        .poll(async () => topic.evaluate((element) => getComputedStyle(element).boxShadow), {
          timeout: 3_000,
        })
        .toContain(rgb)
    }
    await expect(canvas.getByText(longTitle, { exact: true })).toBeVisible()
    await expect(topic).toHaveAttribute('data-status', 'todo')
    await expectRing('rgb(140, 143, 150)')

    await topic.click()
    const detailTitle = page.getByTestId('task-detail-title')
    await expect(detailTitle).toHaveText(longTitle)
    const titleMetrics = await detailTitle.evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        fontSize: style.fontSize,
        height: element.getBoundingClientRect().height,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        title: element.getAttribute('title'),
        lineClamp: style.webkitLineClamp,
      }
    })
    expect(titleMetrics.fontSize).toBe('14px')
    expect(Math.abs(titleMetrics.height - 44)).toBeLessThanOrEqual(1)
    expect(titleMetrics.scrollHeight).toBeGreaterThan(titleMetrics.clientHeight)
    expect(titleMetrics.title).toBe(longTitle)
    expect(titleMetrics.lineClamp).toBe('2')

    const startPause = page.getByTestId('start-pause-button')
    const statusSelect = page.getByTestId('task-status-select')
    await startPause.click()
    await expect(startPause).toHaveText('暂停')
    await expect(statusSelect).toContainText('进行中')
    await expect(topic).toHaveAttribute('data-status', 'in_progress')
    await expectRing('rgb(45, 127, 249)')

    await startPause.click()
    await expect(startPause).toHaveText('开始')
    await expect(statusSelect).toContainText('已暂缓')
    await expect(topic).toHaveAttribute('data-status', 'on_hold')
    await expectRing('rgb(224, 161, 0)')

    await startPause.click()
    await expect(startPause).toHaveText('暂停')
    await expect(statusSelect).toContainText('进行中')
    await expect(topic).toHaveAttribute('data-status', 'in_progress')
    await startPause.click()
    await expect(startPause).toHaveText('开始')

    await selectTaskStatus(page, '已完成')
    await expect(topic).toHaveAttribute('data-status', 'completed')
    await expectRing('rgb(34, 160, 107)')

    const topicBox = await topic.boundingBox()
    expect(topicBox).not.toBeNull()
    if (topicBox) {
      await topic.dblclick({
        position: {
          x: Math.round(topicBox.width * 0.68),
          y: Math.round(topicBox.height / 2),
        },
      })
    }
    const editor = page.locator('#input-box')
    await expect(editor).toBeVisible()
    await expect
      .poll(async () => editor.evaluate(() => window.getSelection()?.toString() ?? ''))
      .toBe('')
    await page.keyboard.type('X')
    await editor.press('Enter')
    await expect(page.getByTestId('save-status')).toHaveText('保存中')
    await expect(page.getByTestId('save-status')).toHaveText('已保存', { timeout: 15_000 })
    const editedText = (await canvas.locator('.me-tpc[data-nodeid]').first().textContent()) ?? ''
    expect(editedText.length).toBeGreaterThan(longTitle.length)
    expect(editedText).toContain('X')

    await canvas.locator('.me-tpc[data-nodeid]').first().click()
    await canvas.locator('.map-container').focus()
    await page.keyboard.press('Tab')
    await expect(editor).toBeVisible()
    await expect
      .poll(async () => editor.evaluate(() => window.getSelection()?.toString() ?? ''))
      .toBe('New Node')
    await page.keyboard.type('Fresh Node')
    await editor.press('Enter')
    await expect(page.getByTestId('save-status')).toHaveText('保存中')
    await expect(page.getByTestId('save-status')).toHaveText('已保存', { timeout: 15_000 })
    await expect(canvas.getByText('Fresh Node', { exact: true })).toBeVisible()
  })
})

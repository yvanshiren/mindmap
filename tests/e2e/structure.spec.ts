import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('结构编辑', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。结构编辑 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-structure-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const mapTitle = `P3-B ${Date.now()}`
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
      throw new Error(`创建结构 E2E 用户失败：${error?.message ?? '未返回用户'}`)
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

  test('新增、编辑、持久化并删除子节点', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByPlaceholder('例如：工作').fill(mapTitle)
    await page.getByRole('button', { name: '创建', exact: true }).click()

    const canvas = page.getByTestId('mindmap-canvas')
    const saveStatus = page.getByTestId('save-status')
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible()

    await canvas.locator('.me-tpc').filter({ hasText: mapTitle }).first().click()
    await page.keyboard.press('Tab')

    const editor = page.locator('#input-box')
    await expect(editor).toBeVisible()
    await expect(saveStatus).toHaveText('保存中')
    await expect(saveStatus).toHaveText('已保存', { timeout: 15_000 })
    await expect(editor).toBeFocused()
    await editor.fill(childTitle)
    await editor.press('Enter')
    await expect(canvas.getByText(childTitle, { exact: true })).toBeVisible()
    await expect(saveStatus).toHaveText('保存中')
    await expect(saveStatus).toHaveText('已保存', { timeout: 15_000 })

    await page.reload()
    await page.waitForURL('**/workspace')
    await expect(page.getByTestId('mindmap-canvas').getByText(childTitle, { exact: true })).toBeVisible()

    const reloadedCanvas = page.getByTestId('mindmap-canvas')
    await reloadedCanvas.locator('.me-tpc').filter({ hasText: childTitle }).first().click()
    await page.keyboard.press('Delete')

    const confirmDialog = page.locator('.el-dialog').filter({ hasText: '删除任务' })
    await expect(confirmDialog).toBeVisible()
    await confirmDialog.getByRole('button', { name: '删除', exact: true }).click()
    await expect(reloadedCanvas.getByText(childTitle, { exact: true })).toHaveCount(0)
    await expect(saveStatus).toHaveText('保存中')
    await expect(saveStatus).toHaveText('已保存', { timeout: 15_000 })

    await page.reload()
    await page.waitForURL('**/workspace')
    await expect(
      page.getByTestId('mindmap-canvas').getByText(childTitle, { exact: true }),
    ).toHaveCount(0)
  })
})

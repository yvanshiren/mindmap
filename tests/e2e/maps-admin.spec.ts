import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('空间管理', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。空间管理 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-maps-admin-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const mapTitle = `Admin ${Date.now()}`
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
      throw new Error(`创建空间管理 E2E 用户失败：${error?.message ?? '未返回用户'}`)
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

  test('双击 Enter 只创建一次、完成后分组并可无输入删除', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    const nameInput = page.getByPlaceholder('例如：工作')
    await nameInput.fill(mapTitle)
    await nameInput.press('Enter')
    await page.keyboard.press('Enter')

    const canvas = page.getByTestId('mindmap-canvas')
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: mapTitle, exact: true })).toHaveCount(1)

    await canvas.locator('.me-tpc').filter({ hasText: mapTitle }).first().click()
    await expect(page.getByTestId('task-detail-title')).toHaveText(mapTitle)
    const statusSelect = page.getByTestId('task-status-select')
    await expect(statusSelect).toBeEnabled()
    await statusSelect.click()
    await page
      .locator('.el-popper:visible')
      .getByRole('option', { name: '已完成', exact: true })
      .click()

    await expect(page.getByTestId('completed-maps-count')).toHaveText('1')
    await page.getByTestId('completed-maps-toggle').click()
    await expect(
      page.getByTestId('completed-maps-list').getByRole('button', { name: mapTitle, exact: true }),
    ).toBeVisible()

    await canvas.locator('.me-tpc').filter({ hasText: mapTitle }).first().click()
    await canvas.locator('.map-container').focus()
    await page.keyboard.press('Tab')
    const editor = page.locator('#input-box')
    await expect(editor).toBeVisible()
    await editor.fill(childTitle)
    await editor.press('Enter')
    await expect(page.getByTestId('save-status')).toHaveText('已保存', { timeout: 15_000 })
    await expect(page.getByTestId('completed-maps-count')).toHaveText('0')
    await expect(page.getByRole('button', { name: mapTitle, exact: true })).toHaveCount(1)

    await page.getByRole('button', { name: `${mapTitle} 操作` }).click()
    await page.getByRole('menuitem', { name: '删除', exact: true }).click()
    const deleteDialog = page.locator('.el-dialog').filter({ hasText: '删除后该任务空间' })
    await expect(deleteDialog).toContainText('永久删除，无法恢复')
    await expect(deleteDialog.getByText('输入空间名称确认')).toHaveCount(0)
    await deleteDialog.getByRole('button', { name: '删除', exact: true }).click()
    await expect(page.getByRole('button', { name: mapTitle, exact: true })).toHaveCount(0)
  })
})

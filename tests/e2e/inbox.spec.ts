import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('收件箱', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。收件箱 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-inbox-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const stamp = Date.now()
  const mapTitle = `Inbox ${stamp}`
  const firstContent = `收集一 ${stamp}`
  const secondContent = `收集二 ${stamp}`
  const firstEdited = `收集一已编辑 ${stamp}`
  const thirdContent = `收集三 ${stamp}`
  const fourthContent = `收集四 ${stamp}`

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
      throw new Error(`创建收件箱 E2E 用户失败：${error?.message ?? '未返回用户'}`)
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

  test('快速收集、编辑删除、全选转化并在工作台出现', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByPlaceholder('例如：工作').fill(mapTitle)
    await page.getByRole('button', { name: '创建', exact: true }).click()
    await expect(page.getByTestId('mindmap-canvas').getByText(mapTitle, { exact: true })).toBeVisible()

    await page.keyboard.press('Control+K')
    const captureInput = page.getByPlaceholder('记录一个想法…')
    await expect(captureInput).toBeVisible()
    await expect(captureInput).toBeFocused()
    await captureInput.fill(firstContent)
    await captureInput.press('Enter')
    await expect(page.getByText('已收集', { exact: true }).first()).toBeVisible()
    await expect(captureInput).toHaveValue('')

    await captureInput.fill(secondContent)
    await captureInput.press('Enter')
    await expect(captureInput).toHaveValue('')
    await page.keyboard.press('Escape')
    await expect(captureInput).toBeHidden()

    await page.getByRole('button', { name: '快速收集' }).click()
    await expect(captureInput).toBeVisible()
    await expect(captureInput).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(captureInput).toBeHidden()

    await page.getByRole('link', { name: '收件箱' }).click()
    await page.waitForURL('**/inbox')
    await expect(page.getByTestId('inbox-item')).toHaveCount(2)

    const firstRow = page.getByTestId('inbox-item').filter({ hasText: firstContent })
    await firstRow.getByTestId('inbox-edit').click()
    const editDialog = page.locator('.el-dialog').filter({ hasText: '编辑收件内容' })
    const editInput = editDialog.locator('textarea')
    await editInput.fill(firstEdited)
    await editDialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByText(firstEdited, { exact: true })).toBeVisible()

    const secondRow = page.getByTestId('inbox-item').filter({ hasText: secondContent })
    await secondRow.getByTestId('inbox-delete').click()
    await page.locator('.el-popper:visible').getByRole('button', { name: '删除', exact: true }).click()
    await expect(page.getByTestId('inbox-item')).toHaveCount(1)

    await page.keyboard.press('Control+K')
    await expect(captureInput).toBeVisible()
    await captureInput.fill(thirdContent)
    await captureInput.press('Enter')
    await expect(captureInput).toHaveValue('')
    await captureInput.fill(fourthContent)
    await captureInput.press('Enter')
    await expect(captureInput).toHaveValue('')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('inbox-item')).toHaveCount(3)

    await page.getByTestId('select-all-inbox').click()
    await expect(page.getByTestId('open-convert')).toHaveText('转化所选 (3)')
    await page.getByTestId('open-convert').click()
    await expect(page.getByTestId('convert-dialog')).toBeVisible()
    await expect(page.getByTestId('confirm-convert')).toBeEnabled()
    await page.getByTestId('confirm-convert').click()
    await expect(page.getByText('已转化为 3 个任务', { exact: true })).toBeVisible()
    await expect(page.getByTestId('inbox-item')).toHaveCount(0)

    await page.getByRole('button', { name: mapTitle, exact: true }).click()
    await page.waitForURL('**/workspace')
    const canvas = page.getByTestId('mindmap-canvas')
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible()
    await expect(canvas.getByText(firstEdited, { exact: true })).toBeVisible()
    await expect(canvas.getByText(thirdContent, { exact: true })).toBeVisible()
    await expect(canvas.getByText(fourthContent, { exact: true })).toBeVisible()
  })
})

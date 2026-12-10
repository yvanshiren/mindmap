import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'
import { deleteTestUserWithRetry } from './helpers'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('待办', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。待办 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-todo-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const stamp = Date.now()
  const mapTitle = `Todo space ${stamp}`
  const firstContent = `待办一 ${stamp}`
  const secondContent = `待办二 ${stamp}`
  const firstEdited = `待办一已编辑 ${stamp}`
  const thirdContent = `待办三 ${stamp}`
  const fourthContent = `待办四 ${stamp}`
  const newMapContentA = `新空间甲 ${stamp}`
  const newMapContentB = `新空间乙 ${stamp}`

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
      throw new Error(`创建待办 E2E 用户失败：${error?.message ?? '未返回用户'}`)
    }
    userId = data.user.id
  })

  test.afterAll(async () => {
    if (!admin || !userId) {
      return
    }
    await deleteTestUserWithRetry(admin, userId)
  })

  test('待办列表、编辑删除、批量转化与新建任务空间', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByPlaceholder('例如：工作').fill(mapTitle)
    await page.getByRole('button', { name: '创建', exact: true }).click()
    await expect(page.getByTestId('mindmap-canvas').getByText(mapTitle, { exact: true })).toBeVisible()

    // One merged todo entry in the rail; the old capture/inbox entries are gone.
    await expect(page.getByTestId('rail-todo')).toHaveCount(1)
    await expect(page.getByTestId('rail-capture')).toHaveCount(0)
    await expect(page.getByTestId('rail-inbox')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '待办', exact: true })).toHaveCount(1)

    // Quick capture still works from the global shortcut.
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

    // The todo page shows the list in the second column and the detail on the right.
    await page.getByTestId('rail-todo').click()
    await page.waitForURL('**/todo')
    const sidebarContent = page.getByTestId('sidebar-content')
    await expect(sidebarContent.getByRole('heading', { name: '待办' })).toBeVisible()
    await expect(sidebarContent.getByTestId('todo-quick-capture')).toBeVisible()
    await expect(page.getByTestId('todo-item')).toHaveCount(2)

    const firstRow = page.getByTestId('todo-item').filter({ hasText: firstContent })
    await firstRow.getByTestId('todo-item-content').click()
    await expect(page.getByTestId('todo-detail-content')).toHaveText(firstContent)

    // Editing updates both columns.
    await page.getByTestId('todo-edit').click()
    const editDialog = page.locator('.el-dialog').filter({ hasText: '编辑待办内容' })
    const editInput = editDialog.locator('textarea')
    await editInput.fill(firstEdited)
    await editDialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByTestId('todo-detail-content')).toHaveText(firstEdited)
    await expect(page.getByTestId('todo-item').filter({ hasText: firstEdited })).toBeVisible()

    // Deleting the selected pending item clears the detail area.
    const secondRow = page.getByTestId('todo-item').filter({ hasText: secondContent })
    await secondRow.getByTestId('todo-item-content').click()
    await page.getByTestId('todo-delete').click()
    await page.locator('.el-popper:visible').getByRole('button', { name: '删除', exact: true }).click()
    await expect(page.getByTestId('todo-item')).toHaveCount(1)
    await expect(page.getByTestId('todo-detail-empty')).toBeVisible()

    // Capture two more and convert all pending items into the existing space.
    await page.keyboard.press('Control+K')
    await expect(captureInput).toBeVisible()
    await captureInput.fill(thirdContent)
    await captureInput.press('Enter')
    await expect(captureInput).toHaveValue('')
    await captureInput.fill(fourthContent)
    await captureInput.press('Enter')
    await expect(captureInput).toHaveValue('')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('todo-item')).toHaveCount(3)

    await page.getByTestId('select-all-todo').click()
    await expect(page.getByTestId('open-convert')).toHaveText('整理所选 (3)')
    await page.getByTestId('open-convert').click()
    await expect(page.getByTestId('convert-dialog')).toBeVisible()
    await expect(page.getByTestId('convert-mode-existing')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('confirm-convert')).toBeEnabled()
    await page.getByTestId('confirm-convert').click()
    await expect(page.getByText('已转化为 3 个任务', { exact: true })).toBeVisible()
    await expect(page.getByTestId('todo-item')).toHaveCount(0)
    await expect(page.getByTestId('todo-converted-count')).toHaveText('3')

    // Converted items are folded away until the user expands the group.
    const convertedList = page.getByTestId('todo-converted-list')
    await expect(convertedList).toHaveCount(0)
    await page.getByTestId('todo-converted-toggle').click()
    await expect(convertedList).toBeVisible()
    await expect(page.getByTestId('todo-converted-item')).toHaveCount(3)
    await expect(convertedList).toContainText(firstEdited)
    await expect(convertedList).toContainText(thirdContent)
    await expect(convertedList).toContainText(fourthContent)

    await page.getByTestId('rail-workspace').click()
    await page.waitForURL('**/workspace')
    const canvas = page.getByTestId('mindmap-canvas')
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible()
    await expect(canvas.getByText(firstEdited, { exact: true })).toBeVisible()
    await expect(canvas.getByText(thirdContent, { exact: true })).toBeVisible()
    await expect(canvas.getByText(fourthContent, { exact: true })).toBeVisible()

    // New-space mode creates one task space per selected item.
    await page.keyboard.press('Control+K')
    await expect(captureInput).toBeVisible()
    await captureInput.fill(newMapContentA)
    await captureInput.press('Enter')
    await expect(captureInput).toHaveValue('')
    await captureInput.fill(newMapContentB)
    await captureInput.press('Enter')
    await expect(captureInput).toHaveValue('')
    await page.keyboard.press('Escape')

    await page.getByTestId('rail-todo').click()
    await page.waitForURL('**/todo')
    await expect(page.getByTestId('todo-item')).toHaveCount(2)
    await page.getByTestId('select-all-todo').click()
    await page.getByTestId('open-convert').click()
    await expect(page.getByTestId('convert-dialog')).toBeVisible()
    await page.getByTestId('convert-mode-new-map').click()
    await expect(page.getByTestId('convert-mode-new-map')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('confirm-convert')).toBeEnabled()
    await page.getByTestId('confirm-convert').click()
    await expect(page.getByText('已新建 2 个任务空间', { exact: true })).toBeVisible()
    await expect(page.getByTestId('todo-item')).toHaveCount(0)
    await expect(page.getByTestId('todo-converted-count')).toHaveText('5')

    await page.getByTestId('rail-workspace').click()
    await page.waitForURL('**/workspace')
    const mapList = page.getByTestId('sidebar-content')
    await expect(mapList.getByRole('button', { name: newMapContentA, exact: true })).toBeVisible()
    await expect(mapList.getByRole('button', { name: newMapContentB, exact: true })).toBeVisible()

    await mapList.getByRole('button', { name: newMapContentA, exact: true }).click()
    await expect(
      page.getByTestId('mindmap-canvas').getByText(newMapContentA, { exact: true }),
    ).toBeVisible()
    await mapList.getByRole('button', { name: newMapContentB, exact: true }).click()
    await expect(
      page.getByTestId('mindmap-canvas').getByText(newMapContentB, { exact: true }),
    ).toBeVisible()

    // Legacy inbox URL redirects to todo.
    await page.goto('/inbox')
    await page.waitForURL('**/todo')
    await expect(page.getByTestId('todo-view')).toBeVisible()

    // Review and settings are direct pages: no second column, full-width main area.
    for (const section of ['review', 'settings'] as const) {
      await page.getByTestId(`rail-${section}`).click()
      await page.waitForURL(`**/${section}`)
      await expect(page.getByTestId('sidebar-content')).toHaveCount(0)
      await expect(page.getByTestId('toggle-content-panel')).toHaveCount(0)
      const mainBox = await page.locator('main.shell-content').boundingBox()
      const expectedWidth = await page.evaluate(() => window.innerWidth - 64)
      expect(Math.abs((mainBox?.width ?? 0) - expectedWidth)).toBeLessThanOrEqual(1)
    }
  })
})

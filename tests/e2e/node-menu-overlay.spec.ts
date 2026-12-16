import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'
import { deleteTestUserWithRetry } from './helpers'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('画布浮层与节点快捷菜单', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。浮层与快捷菜单 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-node-menu-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const mapTitle = `Menu ${Date.now()}`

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
      throw new Error(`创建快捷菜单 E2E 用户失败：${error?.message ?? '未返回用户'}`)
    }
    userId = data.user.id
  })

  test.afterAll(async () => {
    if (!admin || !userId) return
    await deleteTestUserWithRetry(admin, userId)
  })

  test('侧栏浮层保持画布视图，节点右键菜单可开始/暂停并打开详情', async ({ page }) => {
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
    const zoomValue = page.getByTestId('zoom-value')
    const detailPanel = page.getByLabel('任务详情')
    const detailTitle = page.getByTestId('task-detail-title')
    const startPause = page.getByTestId('start-pause-button')

    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible({ timeout: 20_000 })
    // Let the mount-time ResizeObserver fit settle before snapshotting the view.
    await page.waitForTimeout(400)

    await root.click()
    await expect(detailTitle).toHaveText(mapTitle)

    const readView = async () => ({
      zoom: (await zoomValue.textContent())?.trim() ?? '',
      transform: await page
        .locator('.map-canvas')
        .evaluate((element) => (element as HTMLElement).style.transform),
      selected: (await detailTitle.textContent())?.trim() ?? '',
    })
    const readCanvasWidth = async () => (await canvas.boundingBox())?.width ?? 0

    const before = await readView()
    expect(before.zoom).toMatch(/^\d+%$/)
    expect(before.transform).toContain('scale(')
    const expectedCanvasWidth = await page.evaluate(() => window.innerWidth - 64)
    expect(Math.abs((await readCanvasWidth()) - expectedCanvasWidth)).toBeLessThanOrEqual(1)

    // Collapsing the left content column must not touch the canvas viewport.
    await page.getByTestId('toggle-content-panel').click()
    await expect(page.getByTestId('sidebar-content')).toHaveCount(0)
    await page.waitForTimeout(250)
    expect(await readView()).toEqual(before)
    expect(Math.abs((await readCanvasWidth()) - expectedCanvasWidth)).toBeLessThanOrEqual(1)

    await page.getByTestId('toggle-content-panel').click()
    await expect(page.getByTestId('sidebar-content')).toBeVisible()
    await page.waitForTimeout(250)
    expect(await readView()).toEqual(before)
    expect(Math.abs((await readCanvasWidth()) - expectedCanvasWidth)).toBeLessThanOrEqual(1)
    // Interacting with the sidebar overlay must not close the detail panel.
    await page.getByTestId('sidebar-content').getByText('任务空间', { exact: true }).click()
    await expect(detailPanel).toHaveAttribute('aria-hidden', 'false')

    // Collapsing and reopening the detail overlay keeps zoom, pan and selection.
    await page.getByRole('button', { name: '收起详情面板' }).click()
    await expect(detailPanel).toHaveAttribute('aria-hidden', 'true')
    await page.waitForTimeout(250)
    expect(await readView()).toEqual(before)
    expect(Math.abs((await readCanvasWidth()) - expectedCanvasWidth)).toBeLessThanOrEqual(1)

    await page.getByRole('button', { name: '展开详情' }).click()
    await expect(detailPanel).toHaveAttribute('aria-hidden', 'false')
    await page.waitForTimeout(250)
    expect(await readView()).toEqual(before)

    // Clicking inside the detail panel keeps it open.
    await detailTitle.click()
    await expect(detailPanel).toHaveAttribute('aria-hidden', 'false')

    // Clicking blank canvas collapses the detail panel; clicking the node reopens it.
    await page.mouse.click(720, 140)
    await expect(detailPanel).toHaveAttribute('aria-hidden', 'true')
    await expect(detailTitle).toHaveText(mapTitle)
    await root.click()
    await expect(detailPanel).toHaveAttribute('aria-hidden', 'false')
    await expect(detailTitle).toHaveText(mapTitle)

    // Dragging across blank canvas (box selection) must not count as a blank click.
    await page.mouse.move(700, 140)
    await page.mouse.down()
    await page.mouse.move(750, 170, { steps: 5 })
    await page.mouse.up()
    await expect(detailPanel).toHaveAttribute('aria-hidden', 'false')

    // A normal click must not open any menu.
    await root.click()
    await expect(page.getByTestId('node-context-menu')).toHaveCount(0)

    // Right-click selects the node and opens a two-action menu at the cursor.
    await root.click({ button: 'right' })
    const menu = page.getByRole('menu', { name: '任务快捷操作' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem')).toHaveCount(2)
    await expect(page.getByTestId('node-menu-toggle')).toHaveText('开始记录')
    await expect(page.getByTestId('node-menu-toggle')).toBeFocused()
    await expect(detailTitle).toHaveText(mapTitle)

    await page.keyboard.press('ArrowDown')
    await expect(page.getByTestId('node-menu-detail')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)

    await root.click({ button: 'right' })
    await expect(menu).toBeVisible()
    await page.getByTestId('node-menu-toggle').click()
    await expect(menu).toHaveCount(0)
    await expect(startPause).toHaveText('暂停')
    await expect(page.getByTestId('active-badge')).toHaveText('记录中')

    // The menu reflects the active session and can pause it.
    await root.click({ button: 'right' })
    await expect(page.getByTestId('node-menu-toggle')).toHaveText('暂停记录')
    await page.getByTestId('node-menu-toggle').click()
    await expect(menu).toHaveCount(0)
    await expect(startPause).toHaveText('开始')
    await expect(page.getByTestId('session-row')).toHaveCount(1)

    // "打开详情" reopens the collapsed detail overlay and keeps the selection.
    await page.getByRole('button', { name: '收起详情面板' }).click()
    await expect(page.getByLabel('任务详情')).toHaveAttribute('aria-hidden', 'true')
    await root.click({ button: 'right' })
    await page.getByTestId('node-menu-detail').click()
    await expect(page.getByLabel('任务详情')).toHaveAttribute('aria-hidden', 'false')
    await expect(detailTitle).toHaveText(mapTitle)

    // Clicking outside dismisses the menu and collapses the detail panel
    // without disturbing selection.
    await root.click({ button: 'right' })
    await expect(menu).toBeVisible()
    await page.mouse.click(720, 160)
    await expect(menu).toHaveCount(0)
    await expect(detailPanel).toHaveAttribute('aria-hidden', 'true')
    await expect(detailTitle).toHaveText(mapTitle)

    // Space toggles start/pause for the selected node when focus is on the canvas.
    await root.click()
    await expect(detailPanel).toHaveAttribute('aria-hidden', 'false')
    await canvas.locator('.map-container').focus()
    await page.keyboard.press('Space')
    await expect(startPause).toHaveText('暂停')
    await page.keyboard.press('Space')
    await expect(startPause).toHaveText('开始')
    await expect(page.getByTestId('session-row')).toHaveCount(2)
  })
})

import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'
import { deleteTestUserWithRetry } from './helpers'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('工作台壳层', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。壳层 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-shell-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const stamp = Date.now()
  const mapA = `Shell A ${stamp}`
  const mapB = `Shell B ${stamp}`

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
      throw new Error(`创建壳层 E2E 用户失败：${error?.message ?? '未返回用户'}`)
    }
    userId = data.user.id
  })

  test.afterAll(async () => {
    if (!admin || !userId) return
    await deleteTestUserWithRetry(admin, userId)
  })

  test('两列侧栏、宽度、缩放、静默去冗余与空间缓存', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    const createMap = async (title: string) => {
      await page.getByRole('button', { name: '新建空间' }).click()
      await page.getByPlaceholder('例如：工作').fill(title)
      await page.getByRole('button', { name: '创建', exact: true }).click()
      await expect(page.getByTestId('mindmap-canvas').getByText(title, { exact: true })).toBeVisible()
    }
    await createMap(mapA)
    await createMap(mapB)

    await expect(page.getByText('TASK SPACE', { exact: true })).toHaveCount(0)
    await expect(page.getByText('编辑任务树，结构变化会自动保存。', { exact: true })).toHaveCount(0)
    await expect(page.getByText('可编辑', { exact: true })).toHaveCount(0)
    await expect(page.getByTestId('layout-control')).toHaveCount(0)

    const sidebarContent = page.getByTestId('sidebar-content')
    await page.getByTestId('rail-todo').hover()
    await expect(sidebarContent.getByRole('heading', { name: '工作空间' })).toBeVisible()
    await expect(sidebarContent.getByRole('heading', { name: '待办' })).toHaveCount(0)

    await page.getByTestId('toggle-content-panel').click()
    await expect(sidebarContent).toBeHidden()
    await page.getByTestId('rail-workspace').hover()
    await expect(sidebarContent).toBeVisible()
    const railBox = await page.getByTestId('rail-workspace').boundingBox()
    expect(railBox).not.toBeNull()
    if (railBox) {
      const corridorY = railBox.y + railBox.height / 2
      await page.mouse.move(railBox.x + railBox.width + 260, corridorY)
      await page.waitForTimeout(500)
      await expect(sidebarContent).toBeVisible()
      await page.mouse.move(railBox.x + railBox.width + 300, corridorY)
      await page.waitForTimeout(500)
      await expect(sidebarContent).toBeHidden()
    }
    await page.mouse.click(720, 320)
    await expect(sidebarContent).toBeHidden()

    await page.getByTestId('rail-workspace').click()
    await expect(sidebarContent).toBeVisible()
    await page.mouse.click(720, 320)
    await expect(sidebarContent).toBeHidden()
    await page.getByTestId('rail-workspace').click()
    await expect(sidebarContent).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sidebarContent).toBeHidden()

    await page.getByTestId('toggle-content-panel').click()
    await expect(sidebarContent).toBeVisible()
    await page.waitForTimeout(220)
    const beforeSidebarWidth = (await sidebarContent.boundingBox())?.width ?? 0
    const sidebarHandle = page.getByTestId('sidebar-resize-handle')
    const sidebarHandleBox = await sidebarHandle.boundingBox()
    expect(sidebarHandleBox).not.toBeNull()
    if (sidebarHandleBox) {
      await page.mouse.move(sidebarHandleBox.x + 1, sidebarHandleBox.y + 100)
      await page.mouse.down()
      await page.mouse.move(sidebarHandleBox.x + 41, sidebarHandleBox.y + 100)
      await page.mouse.up()
      await page.waitForTimeout(220)
    }
    const afterSidebarWidth = (await sidebarContent.boundingBox())?.width ?? 0
    expect(afterSidebarWidth).toBeGreaterThan(beforeSidebarWidth)
    const storedSidebarWidth = await page.evaluate(() => localStorage.getItem('mindmap.sidebarWidth'))
    expect(Math.abs(Number(storedSidebarWidth) - afterSidebarWidth)).toBeLessThanOrEqual(2)
    await sidebarHandle.dblclick()
    await page.waitForTimeout(220)
    expect(Math.abs(((await sidebarContent.boundingBox())?.width ?? 0) - 248)).toBeLessThanOrEqual(2)
    expect(Number(await page.evaluate(() => localStorage.getItem('mindmap.sidebarWidth')))).toBe(248)

    const detail = page.getByLabel('任务详情')
    const beforeDetailWidth = (await detail.boundingBox())?.width ?? 0
    const detailHandle = page.getByTestId('detail-resize-handle')
    const detailHandleBox = await detailHandle.boundingBox()
    expect(detailHandleBox).not.toBeNull()
    if (detailHandleBox) {
      await page.mouse.move(detailHandleBox.x + 3, detailHandleBox.y + 120)
      await page.mouse.down()
      await page.mouse.move(detailHandleBox.x - 37, detailHandleBox.y + 120)
      await page.mouse.up()
      await page.waitForTimeout(220)
    }
    const afterDetailWidth = (await detail.boundingBox())?.width ?? 0
    expect(afterDetailWidth).toBeGreaterThan(beforeDetailWidth)
    const storedDetailWidth = await page.evaluate(() => localStorage.getItem('mindmap.detailWidth'))
    expect(Math.abs(Number(storedDetailWidth) - afterDetailWidth)).toBeLessThanOrEqual(2)
    await detailHandle.dblclick()
    await page.waitForTimeout(220)
    expect(Math.abs(((await detail.boundingBox())?.width ?? 0) - 320)).toBeLessThanOrEqual(2)
    expect(Number(await page.evaluate(() => localStorage.getItem('mindmap.detailWidth')))).toBe(320)

    const zoomValue = page.getByTestId('zoom-value')
    const initialZoom = await zoomValue.textContent()
    await page.getByTestId('zoom-in').click()
    await expect(zoomValue).not.toHaveText(initialZoom ?? '')
    const zoomed = await zoomValue.textContent()
    await page.getByTestId('zoom-out').click()
    await expect(zoomValue).not.toHaveText(zoomed ?? '')
    await page.getByTestId('zoom-fit').click()
    await expect(zoomValue).toHaveText(/^\d+%$/)
    await page.waitForTimeout(250)
    const fitZoom = Number((await zoomValue.textContent())?.replace('%', '') ?? '0')
    await page.locator('.map-container').hover()
    await page.mouse.wheel(0, -240)
    await expect
      .poll(async () => Number((await zoomValue.textContent())?.replace('%', '') ?? '0'))
      .toBeGreaterThan(fitZoom)

    await page.getByRole('button', { name: mapA, exact: true }).click()
    await expect(page.getByTestId('mindmap-canvas').getByText(mapA, { exact: true })).toBeVisible()
    await page.getByRole('button', { name: mapB, exact: true }).click()
    await expect(page.getByTestId('mindmap-canvas').getByText(mapB, { exact: true })).toBeVisible()
    await page.waitForTimeout(150)

    let delayTasks = true
    await page.route('**/rest/v1/tasks*', async (route) => {
      if (delayTasks && route.request().url().includes('map_id=eq.')) {
        delayTasks = false
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 1_200))
      }
      await route.continue()
    })
    const switchStarted = Date.now()
    await page.getByRole('button', { name: mapA, exact: true }).click()
    await expect(page.getByTestId('mindmap-canvas').getByText(mapA, { exact: true })).toBeVisible()
    expect(Date.now() - switchStarted).toBeLessThan(600)
    await expect(page.getByTestId('canvas-loading')).toHaveCount(0)
    await page.waitForTimeout(1_300)
    await page.unroute('**/rest/v1/tasks*')

    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1024, height: 768 },
      { width: 768, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport)
      await page.waitForTimeout(250)
      const fits = await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= window.innerWidth &&
          document.body.scrollWidth <= window.innerWidth,
      )
      expect(fits).toBe(true)
    }
  })
})

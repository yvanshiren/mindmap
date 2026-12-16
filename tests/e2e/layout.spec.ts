import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test } from 'playwright/test'

import { loadTestEnv, TEST_EMAIL_PREFIX } from '../../scripts/test-guard'
import { deleteTestUserWithRetry } from './helpers'

const requiredEnvFiles = ['.env.local', '.env.test.local']
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(resolve(process.cwd(), file)))

test.describe('地图布局', () => {
  test.skip(
    missingEnvFiles.length > 0,
    `缺少环境文件：${missingEnvFiles.join(', ')}。布局 E2E 未运行。`,
  )

  let admin: SupabaseClient
  let userId = ''
  const email = `${TEST_EMAIL_PREFIX}e2e-layout-${Date.now()}@example.com`
  const password = randomBytes(24).toString('base64url')
  const mapTitle = `Layout ${Date.now()}`
  const resizeMapTitle = `Layout Resize ${Date.now()}`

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
      throw new Error(`创建布局 E2E 用户失败：${error?.message ?? '未返回用户'}`)
    }
    userId = data.user.id
  })

  test.afterAll(async () => {
    if (!admin || !userId) {
      return
    }
    await deleteTestUserWithRetry(admin, userId)
  })

  async function readLayout(): Promise<string | undefined> {
    const { data, error } = await admin
      .from('task_maps')
      .select('layout')
      .eq('user_id', userId)
      .eq('title', mapTitle)
      .maybeSingle()
    if (error) {
      throw new Error(`读取布局失败：${error.message}`)
    }
    return data?.layout
  }

  test('默认右侧并在刷新后保持用户选择', async ({ page }) => {
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByPlaceholder('例如：工作').fill(mapTitle)
    await page.getByRole('button', { name: '创建', exact: true }).click()

    let canvas = page.getByTestId('mindmap-canvas')
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible()
    await expect(canvas).toHaveAttribute('data-direction', 'right')

    await canvas.locator('#tbltl').click()
    await expect(canvas).toHaveAttribute('data-direction', 'left')
    await expect.poll(readLayout).toBe('left')

    await page.reload()
    await page.waitForURL('**/workspace')
    canvas = page.getByTestId('mindmap-canvas')
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible()
    await expect(canvas).toHaveAttribute('data-direction', 'left')

    await canvas.locator('#tbltr').click()
    await expect(canvas).toHaveAttribute('data-direction', 'right')
    await expect.poll(readLayout).toBe('right')

    await page.reload()
    await page.waitForURL('**/workspace')
    canvas = page.getByTestId('mindmap-canvas')
    await expect(canvas.getByText(mapTitle, { exact: true })).toBeVisible()
    await expect(canvas).toHaveAttribute('data-direction', 'right')
  })

  test('调整窗口大小保持缩放与平移，手动缩放与适应仍可用', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/login')
    await page.getByPlaceholder('you@example.com').fill(email)
    await page.getByPlaceholder('请输入密码').fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL('**/workspace')

    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByPlaceholder('例如：工作').fill(resizeMapTitle)
    await page.getByRole('button', { name: '创建', exact: true }).click()

    const canvas = page.getByTestId('mindmap-canvas')
    const zoomValue = page.getByTestId('zoom-value')
    const mapCanvas = page.locator('.map-canvas')
    const rootTopic = canvas.locator('.me-root > .me-tpc').first()
    const rootWrapper = canvas.locator('.me-root').first()
    const saveStatus = page.getByTestId('save-status')

    await expect(rootTopic).toContainText(resizeMapTitle, { timeout: 20_000 })

    for (const title of ['分支一', '分支二']) {
      await rootTopic.click()
      await page.keyboard.press('Tab')
      const editor = page.locator('#input-box')
      await expect(editor).toBeVisible()
      await editor.fill(title)
      await editor.press('Enter')
      await expect(
        canvas.locator('.me-tpc').filter({ hasText: title }).first(),
      ).toBeVisible()
    }
    await expect(saveStatus).toHaveText('保存中')
    await expect(saveStatus).toHaveText('已保存', { timeout: 15_000 })

    const readZoom = async () =>
      Number(((await zoomValue.textContent()) ?? '').replace('%', ''))
    const readView = async () => {
      const box = await rootWrapper.boundingBox()
      return {
        zoom: (await zoomValue.textContent())?.trim() ?? '',
        transform: await mapCanvas.evaluate((element) => element.style.transform),
        rootCenterX: box ? box.x + box.width / 2 : Number.NaN,
        rootCenterY: box ? box.y + box.height / 2 : Number.NaN,
      }
    }

    await page.waitForTimeout(300)
    const fitView = await readView()
    const fitZoom = await readZoom()
    expect(fitZoom).toBeGreaterThan(0)

    await page.getByTestId('zoom-in').click()
    await expect(zoomValue).not.toHaveText(`${fitZoom}%`)
    const zoomedZoom = await readZoom()
    expect(zoomedZoom).toBeGreaterThan(fitZoom)
    const zoomedView = await readView()
    expect(zoomedView.transform).not.toBe(fitView.transform)

    const panPoint = await page.evaluate(() => {
      const host = document.querySelector('[data-testid="mindmap-canvas"]')
      if (!host) return null
      const rect = host.getBoundingClientRect()
      for (let y = rect.top + rect.height * 0.7; y < rect.bottom - 120; y += 20) {
        for (let x = rect.left + 360; x < rect.right - 420; x += 20) {
          const target = document.elementFromPoint(x, y)
          if (!target) continue
          if (
            target.closest(
              '.me-tpc, button, aside, .zoom-controls, .mind-elixir-toolbar, .canvas-status',
            )
          ) {
            continue
          }
          if (
            target.classList.contains('map-canvas') ||
            target.classList.contains('me-nodes') ||
            target.classList.contains('map-container')
          ) {
            return { x, y }
          }
        }
      }
      return null
    })
    expect(panPoint).not.toBeNull()
    if (panPoint) {
      await page.mouse.move(panPoint.x, panPoint.y)
      await page.mouse.down({ button: 'right' })
      await page.mouse.move(panPoint.x + 140, panPoint.y - 70, { steps: 8 })
      await page.mouse.up({ button: 'right' })
    }
    await page.waitForTimeout(100)

    await rootTopic.click()
    const selectedNodeId = await canvas
      .locator('.me-tpc.selected')
      .first()
      .getAttribute('data-nodeid')
    expect(selectedNodeId).toBeTruthy()

    const pannedView = await readView()
    expect(pannedView.zoom).toBe(zoomedView.zoom)
    expect(pannedView.transform).not.toBe(zoomedView.transform)

    const assertViewPreserved = async () => {
      const view = await readView()
      expect(view.zoom).toBe(pannedView.zoom)
      expect(view.transform).toBe(pannedView.transform)
      expect(Math.abs(view.rootCenterX - pannedView.rootCenterX)).toBeLessThanOrEqual(1)
      expect(Math.abs(view.rootCenterY - pannedView.rootCenterY)).toBeLessThanOrEqual(1)
      await expect(canvas.locator('.me-tpc.selected')).toHaveAttribute(
        'data-nodeid',
        selectedNodeId ?? '',
      )
    }

    for (const viewport of [
      { width: 1024, height: 640 },
      { width: 1360, height: 820 },
      { width: 1280, height: 720 },
    ]) {
      await page.setViewportSize(viewport)
      // The regression was a 150ms debounced re-fit after each resize.
      await page.waitForTimeout(450)
      await assertViewPreserved()
    }

    await page.getByTestId('zoom-in').click()
    await expect(zoomValue).not.toHaveText(pannedView.zoom)
    const zoomedAgain = await readZoom()
    expect(zoomedAgain).toBeGreaterThan(zoomedZoom)

    await page.getByTestId('zoom-out').click()
    await expect(zoomValue).toHaveText(pannedView.zoom)
    expect(await readZoom()).toBe(zoomedZoom)

    await page.getByTestId('zoom-fit').click()
    await expect(zoomValue).toHaveText(`${fitZoom}%`)
    const fitted = await readView()
    expect(fitted.transform).not.toBe(pannedView.transform)
    const canvasBox = await canvas.boundingBox()
    expect(canvasBox).not.toBeNull()
    if (canvasBox) {
      expect(
        Math.abs(fitted.rootCenterX - (canvasBox.x + canvasBox.width / 2)),
      ).toBeLessThanOrEqual(2)
      expect(
        Math.abs(fitted.rootCenterY - (canvasBox.y + canvasBox.height / 2)),
      ).toBeLessThanOrEqual(2)
    }
  })
})

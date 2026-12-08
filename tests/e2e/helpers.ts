import type { SupabaseClient } from '@supabase/supabase-js'
import { expect, type Page } from 'playwright/test'

import { assertTestEmail } from '../../scripts/test-guard'

const DELETE_RETRIES = 3
const DELETE_RETRY_DELAY_MS = 500

const delay = (milliseconds: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds)
  })

export async function deleteTestUserWithRetry(
  admin: SupabaseClient,
  userId: string,
): Promise<void> {
  const { data, error: lookupError } = await admin.auth.admin.getUserById(userId)
  const email = data.user?.email ?? ''
  if (lookupError || !email) {
    throw new Error(`拒绝删除测试用户：无法读取用户 ${userId} 的邮箱`)
  }
  assertTestEmail(email)

  let lastMessage = ''
  for (let attempt = 1; attempt <= DELETE_RETRIES; attempt += 1) {
    const { error } = await admin.auth.admin.deleteUser(userId)
    if (!error) {
      return
    }
    lastMessage = error.message
    if (attempt < DELETE_RETRIES) {
      await delay(DELETE_RETRY_DELAY_MS)
    }
  }

  throw new Error(
    `删除测试用户 ${email} 失败（重试 ${DELETE_RETRIES} 次）：${lastMessage}`,
  )
}

export async function selectTaskStatus(page: Page, label: string): Promise<void> {
  const select = page.getByTestId('task-status-select')
  await expect(select).toBeEnabled({ timeout: 10_000 })
  const trigger = select.locator('.el-select__wrapper')
  await trigger.click()
  const popper = page.locator('.el-popper:visible')
  try {
    await expect(popper).toBeVisible({ timeout: 1_500 })
  } catch {
    await trigger.click({ force: true })
    await select.getByRole('combobox').focus()
    await page.keyboard.press('ArrowDown')
    await expect(popper).toBeVisible({ timeout: 5_000 })
  }
  await popper.getByRole('option', { name: label, exact: true }).click()
  await expect(select).toContainText(label)
}

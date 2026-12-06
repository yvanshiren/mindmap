import { describe, expect, it } from 'vitest'

import { mapAuthError } from '@/utils/errors'

describe('mapAuthError', () => {
  it('maps invalid credentials to a readable Chinese message', () => {
    expect(mapAuthError({ message: 'Invalid login credentials' })).toBe(
      '邮箱或密码错误，请重新输入',
    )
  })

  it('maps an unconfirmed email', () => {
    expect(mapAuthError({ code: 'email_not_confirmed' })).toBe(
      '邮箱尚未确认，请先查看确认邮件',
    )
  })

  it('maps rate limits', () => {
    expect(mapAuthError({ status: 429, message: 'Too many requests' })).toBe(
      '操作过于频繁，请稍后再试',
    )
  })

  it('maps network failures and keeps a fallback for unknown errors', () => {
    expect(mapAuthError(new Error('Failed to fetch'))).toBe('网络连接失败，请检查网络后重试')
    expect(mapAuthError({ message: 'unknown' }, '自定义提示')).toBe('自定义提示')
  })
})

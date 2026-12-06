interface ErrorLike {
  code?: unknown
  message?: unknown
  name?: unknown
  status?: unknown
}

export function mapAuthError(error: unknown, fallback = '操作失败，请稍后重试'): string {
  const value = (error ?? {}) as ErrorLike
  const code = typeof value.code === 'string' ? value.code : ''
  const message = typeof value.message === 'string' ? value.message : ''
  const name = typeof value.name === 'string' ? value.name : ''
  const status = typeof value.status === 'number' ? value.status : 0
  const detail = `${code} ${message} ${name}`

  if (/invalid login credentials|invalid_credentials/i.test(detail)) {
    return '邮箱或密码错误，请重新输入'
  }

  if (/email not confirmed|email_not_confirmed/i.test(detail)) {
    return '邮箱尚未确认，请先查看确认邮件'
  }

  if (
    status === 429 ||
    /rate limit|too many requests|over_email_send_rate_limit|over_request_rate_limit/i.test(detail)
  ) {
    return '操作过于频繁，请稍后再试'
  }

  if (
    /failed to fetch|fetch failed|load failed|network ?error|network request failed|net::err/i.test(
      detail,
    ) ||
    name === 'AuthRetryableFetchError'
  ) {
    return '网络连接失败，请检查网络后重试'
  }

  return fallback
}

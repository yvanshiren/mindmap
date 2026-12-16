import { describe, expect, it } from 'vitest'

import { shouldShowBall } from '@/desktop/visibility'

describe('shouldShowBall', () => {
  it('hides the ball when there is no active work session', () => {
    expect(
      shouldShowBall({
        active: false,
        mainVisible: false,
        mainFocused: false,
        mainMinimized: true,
      }),
    ).toBe(false)
  })

  it('hides the ball while the main window is visible, focused and not minimized', () => {
    expect(
      shouldShowBall({
        active: true,
        mainVisible: true,
        mainFocused: true,
        mainMinimized: false,
      }),
    ).toBe(false)
  })

  it('shows the ball when the main window is blurred, minimized or hidden', () => {
    expect(
      shouldShowBall({
        active: true,
        mainVisible: true,
        mainFocused: false,
        mainMinimized: false,
      }),
    ).toBe(true)
    expect(
      shouldShowBall({
        active: true,
        mainVisible: true,
        mainFocused: true,
        mainMinimized: true,
      }),
    ).toBe(true)
    expect(
      shouldShowBall({
        active: true,
        mainVisible: false,
        mainFocused: true,
        mainMinimized: false,
      }),
    ).toBe(true)
    expect(
      shouldShowBall({
        active: true,
        mainVisible: true,
        mainFocused: false,
        mainMinimized: true,
      }),
    ).toBe(true)
  })
})

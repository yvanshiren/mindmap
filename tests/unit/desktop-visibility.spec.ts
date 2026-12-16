import { describe, expect, it } from 'vitest'

import { shouldShowBall } from '@/desktop/visibility'

describe('shouldShowBall', () => {
  it('hides the ball when there is no active or paused work', () => {
    expect(
      shouldShowBall({
        active: false,
        mainVisible: false,
        mainFocused: false,
        mainMinimized: true,
      }),
    ).toBe(false)
    expect(
      shouldShowBall({
        active: false,
        paused: false,
        mainVisible: true,
        mainFocused: false,
        mainMinimized: false,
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
    expect(
      shouldShowBall({
        active: false,
        paused: true,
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

  it('shows the ball for a paused task while the main window is not in the foreground', () => {
    expect(
      shouldShowBall({
        active: false,
        paused: true,
        mainVisible: true,
        mainFocused: false,
        mainMinimized: false,
      }),
    ).toBe(true)
    expect(
      shouldShowBall({
        active: false,
        paused: true,
        mainVisible: true,
        mainFocused: true,
        mainMinimized: true,
      }),
    ).toBe(true)
    expect(
      shouldShowBall({
        active: false,
        paused: true,
        mainVisible: false,
        mainFocused: false,
        mainMinimized: false,
      }),
    ).toBe(true)
  })

  it('keeps the ball hidden when the user hides it from the tray', () => {
    expect(
      shouldShowBall({
        active: true,
        paused: true,
        manualHidden: true,
        mainVisible: false,
        mainFocused: false,
        mainMinimized: false,
      }),
    ).toBe(false)
    expect(
      shouldShowBall({
        active: true,
        manualHidden: true,
        mainVisible: true,
        mainFocused: false,
        mainMinimized: false,
      }),
    ).toBe(false)
    expect(
      shouldShowBall({
        active: false,
        paused: true,
        manualHidden: true,
        mainVisible: true,
        mainFocused: true,
        mainMinimized: true,
      }),
    ).toBe(false)
  })

  it('restores automatic visibility when manual hiding is cleared', () => {
    expect(
      shouldShowBall({
        active: true,
        paused: false,
        manualHidden: false,
        mainVisible: true,
        mainFocused: false,
        mainMinimized: false,
      }),
    ).toBe(true)
    expect(
      shouldShowBall({
        active: true,
        paused: false,
        manualHidden: false,
        mainVisible: true,
        mainFocused: true,
        mainMinimized: false,
      }),
    ).toBe(false)
  })
})

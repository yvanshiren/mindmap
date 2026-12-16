export interface BallVisibilityInput {
  active: boolean
  mainVisible: boolean
  mainFocused: boolean
  mainMinimized: boolean
}

/**
 * The ball is shown only when there is an active work session and the main
 * window is not in the foreground (visible, focused and not minimized).
 */
export function shouldShowBall({
  active,
  mainVisible,
  mainFocused,
  mainMinimized,
}: BallVisibilityInput): boolean {
  if (!active) {
    return false
  }
  const mainInForeground = mainVisible && mainFocused && !mainMinimized
  return !mainInForeground
}

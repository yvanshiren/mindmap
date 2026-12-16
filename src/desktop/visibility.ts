export interface BallVisibilityInput {
  active: boolean
  paused?: boolean
  manualHidden?: boolean
  mainVisible: boolean
  mainFocused: boolean
  mainMinimized: boolean
}

/**
 * The ball is shown when there is an active work session or a tracked paused
 * task, the user has not hidden it from the tray, and the main window is not in
 * the foreground (visible, focused and not minimized).
 */
export function shouldShowBall({
  active,
  paused = false,
  manualHidden = false,
  mainVisible,
  mainFocused,
  mainMinimized,
}: BallVisibilityInput): boolean {
  if (manualHidden || (!active && !paused)) {
    return false
  }
  const mainInForeground = mainVisible && mainFocused && !mainMinimized
  return !mainInForeground
}

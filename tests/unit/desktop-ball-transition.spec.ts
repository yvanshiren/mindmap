import { describe, expect, it } from 'vitest'

import type { BallMonitor } from '@/desktop/ballGeometry'
import {
  BALL_CARD_ENTER_MS,
  BALL_CARD_HIDDEN_SCALE,
  BALL_CARD_LEAVE_MS,
  BALL_CARD_LEAVE_SETTLE_MS,
  resolveCardTransformOrigin,
  waitForNextPaint,
} from '@/desktop/ballTransition'

const monitorFullHd: BallMonitor = {
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1,
}

const monitorRetina: BallMonitor = {
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor: 2,
}

describe('ball card transition helpers', () => {
  it('keeps the transition brief and within the 140-200ms range', () => {
    expect(BALL_CARD_ENTER_MS).toBeGreaterThanOrEqual(140)
    expect(BALL_CARD_ENTER_MS).toBeLessThanOrEqual(200)
    expect(BALL_CARD_LEAVE_MS).toBeGreaterThanOrEqual(140)
    expect(BALL_CARD_LEAVE_MS).toBeLessThanOrEqual(200)
    expect(BALL_CARD_LEAVE_SETTLE_MS).toBeGreaterThan(BALL_CARD_LEAVE_MS)
    expect(BALL_CARD_HIDDEN_SCALE).toBeLessThan(1)
    expect(BALL_CARD_HIDDEN_SCALE).toBeGreaterThan(0.8)
  })

  it('anchors the card transform origin at the collapsed ball center', () => {
    expect(resolveCardTransformOrigin({ x: 100, y: 120 }, [monitorFullHd])).toEqual({
      x: 32,
      y: 32,
    })
    expect(resolveCardTransformOrigin({ x: 0, y: 0 }, [monitorFullHd])).toEqual({
      x: 32,
      y: 32,
    })
  })

  it('follows the ball when the expanded card is clamped away from screen edges', () => {
    expect(resolveCardTransformOrigin({ x: 1856, y: 1016 }, [monitorFullHd])).toEqual({
      x: 228,
      y: 118,
    })
  })

  it('uses logical CSS pixels on high-DPI monitors', () => {
    expect(resolveCardTransformOrigin({ x: 1800, y: 1000 }, [monitorRetina])).toEqual({
      x: 228,
      y: 118,
    })
    expect(resolveCardTransformOrigin({ x: 0, y: 0 }, [monitorRetina])).toEqual({
      x: 32,
      y: 32,
    })
  })

  it('keeps the computed origin inside the card when the ball sits at an edge', () => {
    const tiny: BallMonitor = {
      workArea: { x: 0, y: 0, width: 200, height: 100 },
      scaleFactor: 1,
    }
    const origin = resolveCardTransformOrigin({ x: 0, y: 0 }, [tiny])

    expect(origin.x).toBeGreaterThanOrEqual(0)
    expect(origin.y).toBeGreaterThanOrEqual(0)
    expect(origin.x).toBeLessThanOrEqual(260)
    expect(origin.y).toBeLessThanOrEqual(150)
  })

  it('resolves waitForNextPaint after a frame or fallback timer', async () => {
    let settled = false
    const pending = waitForNextPaint().then(() => {
      settled = true
    })
    expect(settled).toBe(false)
    await pending
    expect(settled).toBe(true)
  })
})

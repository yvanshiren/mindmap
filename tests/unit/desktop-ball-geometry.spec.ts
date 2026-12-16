import { describe, expect, it } from 'vitest'

import {
  BALL_POSITION_STORAGE_KEY,
  BALL_WINDOW_SIZE,
  CARD_WINDOW_SIZE,
  clampToArea,
  findPhysicalMonitor,
  parseStoredPosition,
  readStoredBallPosition,
  resolveCollapsedBounds,
  resolveExpandedBounds,
  scaleLogicalSize,
  writeStoredBallPosition,
  type BallMonitor,
} from '@/desktop/ballGeometry'

const monitorFullHd: BallMonitor = {
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1,
}

const monitorRetinaLeft: BallMonitor = {
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor: 2,
}

const monitorMixedDpi: BallMonitor[] = [
  { workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1 },
  { workArea: { x: 1920, y: 0, width: 3840, height: 2120 }, scaleFactor: 2 },
]

describe('ball geometry', () => {
  it('clamps a physical position into the work area', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1080 }

    expect(clampToArea({ x: 1900, y: 1070 }, BALL_WINDOW_SIZE, area)).toEqual({
      x: 1856,
      y: 1016,
    })
    expect(clampToArea({ x: -50, y: -20 }, BALL_WINDOW_SIZE, area)).toEqual({ x: 0, y: 0 })
    expect(clampToArea({ x: 100, y: 100 }, BALL_WINDOW_SIZE, area)).toEqual({ x: 100, y: 100 })
  })

  it('clamps the expanded card near screen edges while keeping the collapsed anchor stable', () => {
    const anchor = { x: 1856, y: 1016 }

    expect(resolveExpandedBounds(anchor, [monitorFullHd])).toEqual({
      position: { x: 1660, y: 930 },
      size: { width: 260, height: 150 },
    })
    expect(resolveCollapsedBounds(anchor, [monitorFullHd])).toEqual({
      position: { x: 1856, y: 1016 },
      size: { width: 64, height: 64 },
    })
  })

  it('scales window sizes in physical pixels for high-DPI monitors', () => {
    expect(scaleLogicalSize(BALL_WINDOW_SIZE, 2)).toEqual({ width: 128, height: 128 })
    expect(scaleLogicalSize(CARD_WINDOW_SIZE, 1.5)).toEqual({ width: 390, height: 225 })

    expect(resolveCollapsedBounds({ x: 1800, y: 1000 }, [monitorRetinaLeft])).toEqual({
      position: { x: 1792, y: 952 },
      size: { width: 128, height: 128 },
    })
    expect(resolveExpandedBounds({ x: 1800, y: 1000 }, [monitorRetinaLeft])).toEqual({
      position: { x: 1400, y: 780 },
      size: { width: 520, height: 300 },
    })
  })

  it('keeps mixed-DPI multi-monitor positions on the monitor that contains the physical point', () => {
    expect(findPhysicalMonitor({ x: 3000, y: 500 }, monitorMixedDpi)).toBe(monitorMixedDpi[1])
    expect(resolveCollapsedBounds({ x: 3000, y: 500 }, monitorMixedDpi)).toEqual({
      position: { x: 3000, y: 500 },
      size: { width: 128, height: 128 },
    })
    expect(resolveExpandedBounds({ x: 3000, y: 500 }, monitorMixedDpi)).toEqual({
      position: { x: 3000, y: 500 },
      size: { width: 520, height: 300 },
    })

    expect(resolveCollapsedBounds({ x: 5800, y: 2200 }, monitorMixedDpi)).toEqual({
      position: { x: 5632, y: 1992 },
      size: { width: 128, height: 128 },
    })
    expect(resolveExpandedBounds({ x: 5800, y: 2200 }, monitorMixedDpi)).toEqual({
      position: { x: 5240, y: 1820 },
      size: { width: 520, height: 300 },
    })
  })

  it('supports monitors with negative physical coordinates and non-integer scaling', () => {
    const leftMonitor: BallMonitor = {
      workArea: { x: -1920, y: 0, width: 1920, height: 1080 },
      scaleFactor: 1.5,
    }

    expect(resolveCollapsedBounds({ x: -90, y: 100 }, [leftMonitor])).toEqual({
      position: { x: -96, y: 100 },
      size: { width: 96, height: 96 },
    })
    expect(resolveExpandedBounds({ x: -90, y: 100 }, [leftMonitor])).toEqual({
      position: { x: -390, y: 100 },
      size: { width: 390, height: 225 },
    })
  })

  it('falls back to the nearest monitor when a saved position is off-screen', () => {
    const secondary: BallMonitor = {
      workArea: { x: 1920, y: 0, width: 1920, height: 1080 },
      scaleFactor: 1,
    }

    expect(findPhysicalMonitor({ x: 5000, y: 100 }, [monitorFullHd, secondary])).toBe(secondary)
    expect(resolveCollapsedBounds({ x: 5000, y: 100 }, [monitorFullHd, secondary])).toEqual({
      position: { x: 3776, y: 100 },
      size: { width: 64, height: 64 },
    })
  })

  it('uses the window scale factor when the monitor list is unavailable', () => {
    expect(resolveCollapsedBounds({ x: 100, y: 120 }, [], 2)).toEqual({
      position: { x: 100, y: 120 },
      size: { width: 128, height: 128 },
    })
    expect(resolveExpandedBounds({ x: 100, y: 120 }, [], 1.5)).toEqual({
      position: { x: 100, y: 120 },
      size: { width: 390, height: 225 },
    })
  })

  it('reads and writes the stored physical position defensively', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    }

    writeStoredBallPosition({ x: 12.5, y: 34 }, storage)
    expect(store.has(BALL_POSITION_STORAGE_KEY)).toBe(true)
    expect(JSON.parse(store.get(BALL_POSITION_STORAGE_KEY) ?? '')).toMatchObject({
      version: 2,
      x: 12.5,
      y: 34,
    })
    expect(readStoredBallPosition(storage)).toEqual({ x: 12.5, y: 34 })

    store.set(BALL_POSITION_STORAGE_KEY, 'not-json')
    expect(readStoredBallPosition(storage)).toBeNull()

    store.set(BALL_POSITION_STORAGE_KEY, JSON.stringify({ x: '10', y: 20 }))
    expect(readStoredBallPosition(storage)).toBeNull()

    expect(parseStoredPosition(JSON.stringify({ version: 1, x: 10, y: 20 }))).toEqual({
      x: 10,
      y: 20,
    })
  })
})

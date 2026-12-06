import { describe, expect, it } from 'vitest'

import {
  DEFAULT_MAP_LAYOUT,
  directionToLayout,
  layoutToDirection,
} from '@/utils/layout'

describe('mind map layout mapping', () => {
  it('defaults to right-side layout', () => {
    expect(DEFAULT_MAP_LAYOUT).toBe('right')
    expect(layoutToDirection(DEFAULT_MAP_LAYOUT)).toBe(1)
  })

  it('maps every layout to the Mind Elixir direction and back', () => {
    expect(layoutToDirection('right')).toBe(1)
    expect(layoutToDirection('left')).toBe(0)
    expect(layoutToDirection('even')).toBe(2)
    expect(layoutToDirection('down')).toBe(3)

    expect(directionToLayout(1)).toBe('right')
    expect(directionToLayout(0)).toBe('left')
    expect(directionToLayout(2)).toBe('even')
    expect(directionToLayout(3)).toBe('down')
  })

  it('falls back to right for an unknown direction', () => {
    expect(directionToLayout(99)).toBe('right')
  })
})

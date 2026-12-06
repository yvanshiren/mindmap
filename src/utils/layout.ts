import type { TaskMapLayout } from '@/types/domain'

export type MindElixirDirection = 0 | 1 | 2 | 3

export const DEFAULT_MAP_LAYOUT: TaskMapLayout = 'right'

export function layoutToDirection(layout: TaskMapLayout): MindElixirDirection {
  switch (layout) {
    case 'left':
      return 0
    case 'even':
      return 2
    case 'down':
      return 3
    default:
      return 1
  }
}

export function directionToLayout(direction: number): TaskMapLayout {
  switch (direction) {
    case 0:
      return 'left'
    case 2:
      return 'even'
    case 3:
      return 'down'
    default:
      return DEFAULT_MAP_LAYOUT
  }
}

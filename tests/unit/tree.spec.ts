import { describe, expect, it } from 'vitest'

import type { Task } from '@/types/domain'
import {
  buildTree,
  flattenTree,
  hashStructure,
  toMindElixirData,
  toStructure,
} from '@/utils/tree'

function task(overrides: Partial<Task> & Pick<Task, 'id' | 'mexId' | 'title'>): Task {
  return {
    mapId: 'map-1',
    parentId: null,
    status: 'todo',
    sortOrder: 0,
    completedAt: null,
    ...overrides,
  }
}

const root = task({ id: 'root-id', mexId: 'root-mex', title: 'Root' })
const childB = task({
  id: 'b-id',
  mexId: 'b-mex',
  title: 'Child B',
  parentId: 'root-id',
  sortOrder: 2,
})
const childA = task({
  id: 'a-id',
  mexId: 'a-mex',
  title: 'Child A',
  parentId: 'root-id',
  sortOrder: 1,
})
const grandchild = task({
  id: 'g-id',
  mexId: 'g-mex',
  title: 'Grandchild',
  parentId: 'a-id',
  sortOrder: 0,
})

describe('tree utilities', () => {
  it('builds a single-root tree ordered by sortOrder', () => {
    const tree = buildTree([grandchild, childB, root, childA])

    expect(tree.mexId).toBe('root-mex')
    expect(tree.children.map((node) => node.mexId)).toEqual(['a-mex', 'b-mex'])
    expect(tree.children[0]?.children.map((node) => node.mexId)).toEqual(['g-mex'])
  })

  it('throws a clear error when there is no root or more than one root', () => {
    expect(() => buildTree([])).toThrow('必须恰好有一个根任务，实际为 0 个')
    expect(() =>
      buildTree([root, task({ id: 'other', mexId: 'other-mex', title: 'Other root' })]),
    ).toThrow('必须恰好有一个根任务，实际为 2 个')
  })

  it('maps database ids and titles to Mind Elixir data', () => {
    const tree = buildTree([root, childA, childB, grandchild])
    const data = toMindElixirData(tree)

    expect(data.nodeData).toMatchObject({
      id: 'root-mex',
      topic: 'Root',
      children: [
        {
          id: 'a-mex',
          topic: 'Child A',
          children: [{ id: 'g-mex', topic: 'Grandchild' }],
        },
        { id: 'b-mex', topic: 'Child B' },
      ],
    })
  })

  it('flattens the tree with parent ids and sibling sort order', () => {
    const tree = buildTree([root, childA, childB, grandchild])

    expect(flattenTree(tree)).toEqual([
      { mexId: 'root-mex', parentMexId: null, title: 'Root', sortOrder: 0 },
      { mexId: 'a-mex', parentMexId: 'root-mex', title: 'Child A', sortOrder: 0 },
      { mexId: 'g-mex', parentMexId: 'a-mex', title: 'Grandchild', sortOrder: 0 },
      { mexId: 'b-mex', parentMexId: 'root-mex', title: 'Child B', sortOrder: 1 },
    ])
  })

  it('converts Mind Elixir data to a stable structure snapshot', () => {
    const data = toMindElixirData(buildTree([grandchild, childB, root, childA]))

    expect(toStructure(data)).toEqual([
      { mexId: 'a-mex', parentMexId: 'root-mex', title: 'Child A', sortOrder: 0 },
      { mexId: 'b-mex', parentMexId: 'root-mex', title: 'Child B', sortOrder: 1 },
      { mexId: 'g-mex', parentMexId: 'a-mex', title: 'Grandchild', sortOrder: 0 },
      { mexId: 'root-mex', parentMexId: null, title: 'Root', sortOrder: 0 },
    ])
  })

  it('hashes structure independent of input order and detects content changes', () => {
    const nodes = [
      { mexId: 'a-mex', parentMexId: 'root-mex', title: 'Child A', sortOrder: 0 },
      { mexId: 'root-mex', parentMexId: null, title: 'Root', sortOrder: 0 },
    ]

    expect(hashStructure(nodes)).toBe(hashStructure([...nodes].reverse()))
    expect(hashStructure(nodes)).not.toBe(
      hashStructure([{ ...nodes[0], title: 'Changed' }, nodes[1]]),
    )
  })
})

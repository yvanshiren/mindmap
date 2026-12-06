import type { MindElixirData, NodeObj } from 'mind-elixir'

import type { StructureNode, Task, TaskNode } from '@/types/domain'

function sortTasks(a: Task, b: Task): number {
  return a.sortOrder - b.sortOrder || a.mexId.localeCompare(b.mexId)
}

export function buildTree(tasks: Task[]): TaskNode {
  const nodes = new Map<string, TaskNode>()

  for (const task of tasks) {
    nodes.set(task.id, { ...task, children: [] })
  }

  const roots: TaskNode[] = []
  for (const node of nodes.values()) {
    if (node.parentId === null) {
      roots.push(node)
      continue
    }

    const parent = nodes.get(node.parentId)
    if (!parent) {
      throw new Error(`任务树数据异常：找不到父任务 ${node.parentId}`)
    }
    parent.children.push(node)
  }

  if (roots.length !== 1) {
    throw new Error(`任务树数据异常：必须恰好有一个根任务，实际为 ${roots.length} 个`)
  }

  const sortChildren = (node: TaskNode) => {
    node.children.sort(sortTasks)
    node.children.forEach(sortChildren)
  }
  sortChildren(roots[0])

  return roots[0]
}

function toMindElixirNode(node: TaskNode): NodeObj {
  return {
    id: node.mexId,
    topic: node.title,
    children: node.children.length > 0 ? node.children.map(toMindElixirNode) : undefined,
  }
}

export function toMindElixirData(root: TaskNode): MindElixirData {
  return { nodeData: toMindElixirNode(root) }
}

export function flattenTree(root: TaskNode): StructureNode[] {
  const result: StructureNode[] = []

  const walk = (node: TaskNode, parentMexId: string | null, sortOrder: number) => {
    result.push({
      mexId: node.mexId,
      parentMexId,
      title: node.title,
      sortOrder,
    })
    node.children.forEach((child, index) => walk(child, node.mexId, index))
  }

  walk(root, null, 0)
  return result
}

export function toStructure(data: MindElixirData): StructureNode[] {
  const result: StructureNode[] = []

  const walk = (node: NodeObj, parentMexId: string | null, sortOrder: number) => {
    const mexId = String(node.id)
    result.push({
      mexId,
      parentMexId,
      title: (node.topic ?? '').trim(),
      sortOrder,
    })
    ;(node.children ?? []).forEach((child, index) => walk(child, mexId, index))
  }

  walk(data.nodeData, null, 0)
  return result.sort((a, b) => a.mexId.localeCompare(b.mexId))
}

export function hashStructure(nodes: StructureNode[]): string {
  const stable = [...nodes]
    .sort((a, b) => a.mexId.localeCompare(b.mexId))
    .map((node) => [node.mexId, node.parentMexId, node.title, node.sortOrder])
  const text = JSON.stringify(stable)
  let hash = 2166136261

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }

  return (hash >>> 0).toString(16).padStart(8, '0')
}

export type TaskStatus = 'todo' | 'in_progress' | 'completed' | 'on_hold'

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'conflict'

export type TaskMapLayout = 'right' | 'left' | 'even' | 'down'

export interface TaskMap {
  id: string
  title: string
  revision: number
  layout: TaskMapLayout
  rootTaskId: string | null
  rootStatus: TaskStatus
  rootCompletedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface Task {
  id: string
  mapId: string
  mexId: string
  parentId: string | null
  title: string
  status: TaskStatus
  sortOrder: number
  completedAt: string | null
}

export interface TaskNode extends Task {
  children: TaskNode[]
}

export interface StructureNode {
  mexId: string
  parentMexId: string | null
  title: string
  sortOrder: number
}

export interface WorkSession {
  id: string
  taskId: string
  startedAt: string
  endedAt: string | null
  note: string | null
  createdAt: string
}

export interface AffectedTask {
  id: string
  status: TaskStatus
  completedAt: string | null
}

export type InboxItemStatus = 'pending' | 'converted'

export interface InboxItem {
  id: string
  content: string
  status: InboxItemStatus
  targetTaskId: string | null
  createdAt: string
  updatedAt: string
}

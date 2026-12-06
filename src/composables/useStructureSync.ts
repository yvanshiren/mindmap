import type MindElixir from 'mind-elixir'
import { ref } from 'vue'

import { loadTasksByMexIds, syncMapStructure } from '@/services/tasks'
import { useMapsStore } from '@/stores/maps'
import { useSessionStore } from '@/stores/session'
import { useTasksStore } from '@/stores/tasks'
import type { StructureNode } from '@/types/domain'
import { flattenTree, hashStructure, toStructure } from '@/utils/tree'

const SYNC_DELAY = 600

export function useStructureSync() {
  const maps = useMapsStore()
  const session = useSessionStore()
  const tasks = useTasksStore()
  const conflictOpen = ref(false)
  const reloading = ref(false)

  let mind: MindElixir | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastSavedHash = ''
  let running = false
  let rerun = false
  let conflictSnapshot = ''

  function readSnapshot(): StructureNode[] {
    return mind ? toStructure(mind.getData()) : []
  }

  function clearTimer() {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }

  function baseline() {
    lastSavedHash = mind ? hashStructure(readSnapshot()) : ''
  }

  function scheduleSync() {
    if (!mind || !lastSavedHash || !tasks.currentMapId || tasks.revision === null) {
      return
    }
    if (tasks.saveStatus === 'conflict') {
      return
    }

    const nodes = readSnapshot()
    if (nodes.length === 0) {
      return
    }
    if (nodes.some((node) => !node.title)) {
      tasks.setSaveStatus('error')
      return
    }

    if (running) {
      rerun = true
      return
    }

    if (hashStructure(nodes) === lastSavedHash) {
      clearTimer()
      if (tasks.saveStatus === 'saving') {
        tasks.setSaveStatus('saved')
      }
      return
    }

    tasks.setSaveStatus('saving')
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      void syncNow()
    }, SYNC_DELAY)
  }

  async function syncNow() {
    if (!mind || !tasks.currentMapId || tasks.revision === null) {
      return
    }
    if (tasks.saveStatus === 'conflict') {
      return
    }

    const instance = mind
    const mapId = tasks.currentMapId
    const baseRevision = tasks.revision
    const nodes = toStructure(instance.getData())

    if (nodes.length === 0) {
      return
    }
    if (nodes.some((node) => !node.title)) {
      tasks.setSaveStatus('error')
      return
    }

    const hash = hashStructure(nodes)
    if (running) {
      rerun = true
      return
    }

    if (hash === lastSavedHash) {
      if (tasks.currentMapId === mapId) {
        tasks.setSaveStatus('saved')
      }
      return
    }

    running = true
    if (tasks.currentMapId === mapId) {
      tasks.setSaveStatus('saving')
    }

    try {
      const result = await syncMapStructure(mapId, baseRevision, nodes)
      maps.setRevision(mapId, result.revision)

      if (mind === instance && tasks.currentMapId === mapId) {
        tasks.setRevision(result.revision)
        lastSavedHash = hash
        const knownMexIds = new Set(
          tasks.tree ? flattenTree(tasks.tree).map((node) => node.mexId) : [],
        )
        const missingMexIds = nodes
          .filter((node) => !knownMexIds.has(node.mexId))
          .map((node) => node.mexId)
        const addedTasks =
          missingMexIds.length > 0 ? await loadTasksByMexIds(mapId, missingMexIds) : []
        tasks.applyStructureSnapshot(nodes, addedTasks)
        tasks.applyAffectedTasks(result.affectedTasks)
        maps.applyRootStatus(result.affectedTasks)
        if (result.activeSession === null) {
          session.clearActive()
        }
        if (!rerun) {
          tasks.setSaveStatus('saved')
        }
      }
    } catch (error) {
      if (mind === instance && tasks.currentMapId === mapId) {
        if (error instanceof Error && error.name === 'REVISION_CONFLICT') {
          conflictSnapshot = JSON.stringify(nodes, null, 2)
          tasks.setSaveStatus('conflict')
          conflictOpen.value = true
        } else {
          tasks.setSaveStatus('error')
        }
      }
    } finally {
      running = false
      if (rerun) {
        rerun = false
        if (!conflictOpen.value && tasks.saveStatus !== 'error') {
          void syncNow()
        }
      }
    }
  }

  function attach(instance: MindElixir) {
    mind = instance
    conflictOpen.value = false
    conflictSnapshot = ''
    baseline()
  }

  function detach() {
    clearTimer()
    mind = null
    lastSavedHash = ''
    running = false
    rerun = false
    conflictOpen.value = false
  }

  function retry() {
    if (tasks.saveStatus !== 'error') {
      return
    }
    clearTimer()
    void syncNow()
  }

  async function copyConflictSnapshot() {
    if (!conflictSnapshot) {
      return
    }
    try {
      await navigator.clipboard.writeText(conflictSnapshot)
    } catch {
      // Clipboard permission failures should not break conflict recovery.
    }
  }

  async function reloadConflict() {
    conflictOpen.value = false
    const mapId = tasks.currentMapId
    if (!mapId) {
      return
    }

    reloading.value = true
    try {
      await maps.load()
      const map = maps.list.find((item) => item.id === mapId)
      if (!map) {
        tasks.clear()
        return
      }
      await tasks.load(map.id, map.revision)
    } catch {
      tasks.setSaveStatus('error')
    } finally {
      reloading.value = false
    }
  }

  function hasUnsavedChanges() {
    return !!mind && !!lastSavedHash && hashStructure(readSnapshot()) !== lastSavedHash
  }

  return {
    conflictOpen,
    reloading,
    attach,
    baseline,
    detach,
    retry,
    reloadConflict,
    copyConflictSnapshot,
    scheduleSync,
    hasUnsavedChanges,
  }
}

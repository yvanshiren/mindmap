<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import TodoList from '@/components/inbox/TodoList.vue'
import { useAuthStore } from '@/stores/auth'
import { useMapsStore } from '@/stores/maps'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import type { TaskMap } from '@/types/domain'

type SidebarSection = 'workspace' | 'todo' | 'review' | 'settings'

const auth = useAuthStore()
const maps = useMapsStore()
const session = useSessionStore()
const ui = useUiStore()
const route = useRoute()
const router = useRouter()
const sidebarEl = ref<HTMLElement | null>(null)
// Only the workspace canvas needs the content column to float above it.
const overlayMode = computed(() => route.name === 'workspace')
// Review and settings are direct pages without a second column.
const hasContentColumn = computed(
  () => route.name === 'workspace' || route.name === 'todo',
)

const mapDialogOpen = ref(false)
const mapDialogMode = ref<'create' | 'rename'>('create')
const mapTitleInput = ref('')
const editingMap = ref<TaskMap | null>(null)
const mapDialogError = ref('')
const mapActionLoading = ref(false)
const creatingMap = ref(false)
const mapLoadError = ref('')
const completedMapsOpen = ref(false)

const overlayOpen = ref(false)
const overlayPinned = ref(false)
const panelSection = ref<SidebarSection>('workspace')
const deleteDialogOpen = ref(false)
const deletingMap = ref<TaskMap | null>(null)
const deleteError = ref('')

let overlayCloseTimer: ReturnType<typeof setTimeout> | null = null
let lastPointerX = 0
let lastPointerY = 0

defineOptions({ name: 'AppSidebar' })

const railItems: Array<{ section: SidebarSection; label: string; icon: string }> = [
  {
    section: 'workspace',
    label: '工作空间',
    icon: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  },
  {
    section: 'todo',
    label: '待办',
    icon: 'M5 4h14v16H5zM8 9l1.5 1.5L12 7.5M8 15h6',
  },
  { section: 'review', label: '每日复盘', icon: 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2' },
  {
    section: 'settings',
    label: '设置',
    icon: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM19.4 15a1.7 1.7 0 0 0 .34 1.86l.06.06-2.12 2.12-.06-.06a1.7 1.7 0 0 0-1.86-.34 1.7 1.7 0 0 0-1.03 1.56V20h-3v-.09A1.7 1.7 0 0 0 10.68 18a1.7 1.7 0 0 0-1.86.34l-.06.06-2.12-2.12.06-.06A1.7 1.7 0 0 0 7.04 15a1.7 1.7 0 0 0-1.56-1.03H5v-3h.09A1.7 1.7 0 0 0 6.68 9.9a1.7 1.7 0 0 0-.34-1.86l-.06-.06 2.12-2.12.06.06A1.7 1.7 0 0 0 10.32 6.2a1.7 1.7 0 0 0 1.03-1.56V4h3v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.86-.34l.06-.06 2.12 2.12-.06.06a1.7 1.7 0 0 0-.34 1.86 1.7 1.7 0 0 0 1.56 1.03H20v3h-.09A1.7 1.7 0 0 0 19.4 15z',
  },
]

const routeSection = computed<SidebarSection>(() => {
  if (route.name === 'todo') return 'todo'
  if (route.name === 'review') return 'review'
  if (route.name === 'settings') return 'settings'
  return 'workspace'
})

const sectionMeta = computed(() => {
  switch (panelSection.value) {
    case 'todo':
      return {
        title: '待办',
        description: '收集、整理并转化为任务。',
        action: '打开待办',
      }
    case 'review':
      return {
        title: '每日复盘',
        description: '回顾每天的投入与完成情况。',
        action: '打开每日复盘',
      }
    case 'settings':
      return {
        title: '设置',
        description: '管理账号与应用偏好。',
        action: '打开设置',
      }
    default:
      return {
        title: '工作空间',
        description: '在任务树里组织当前工作。',
        action: '打开工作空间',
      }
  }
})

watch(
  routeSection,
  (section) => {
    if (!ui.sidebarCollapsed && !overlayOpen.value) {
      panelSection.value = section
    }
  },
  // Each view owns its own AppShell/Sidebar instance, so initialize the panel
  // from the route when navigating directly to /todo or /workspace.
  { immediate: true },
)

watch(
  () => route.name,
  () => {
    if (!hasContentColumn.value) {
      closeOverlay()
    }
  },
)

watch(
  () => ui.sidebarCollapsed,
  (collapsed) => {
    if (!collapsed) {
      closeOverlay()
      panelSection.value = routeSection.value
    }
  },
)

onMounted(async () => {
  document.addEventListener('pointerdown', handleDocumentPointerDown)
  document.addEventListener('pointermove', handleDocumentPointerMove)
  document.addEventListener('keydown', handleDocumentKeydown)
  try {
    await maps.load()
    if (!maps.currentId) {
      const first = maps.activeMaps[0] ?? maps.list[0]
      if (first) {
        maps.select(first.id)
      }
    }
  } catch (error) {
    mapLoadError.value = error instanceof Error ? error.message : '加载任务空间失败'
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
  document.removeEventListener('pointermove', handleDocumentPointerMove)
  document.removeEventListener('keydown', handleDocumentKeydown)
  cancelOverlayClose()
})

function clearOverlayTimer() {
  if (overlayCloseTimer) {
    clearTimeout(overlayCloseTimer)
    overlayCloseTimer = null
  }
}

function cancelOverlayClose() {
  clearOverlayTimer()
}

function scheduleOverlayClose() {
  if (!ui.sidebarCollapsed || !overlayOpen.value || overlayPinned.value) {
    return
  }
  clearOverlayTimer()
  overlayCloseTimer = setTimeout(() => {
    overlayCloseTimer = null
    if (isInHoverCorridor(lastPointerX, lastPointerY)) {
      return
    }
    overlayOpen.value = false
  }, 280)
}

function closeOverlay() {
  clearOverlayTimer()
  overlayOpen.value = false
  overlayPinned.value = false
}

function showOverlay(section: SidebarSection, pinned: boolean) {
  if (!ui.sidebarCollapsed) {
    panelSection.value = section
    return
  }
  clearOverlayTimer()
  panelSection.value = section
  overlayOpen.value = true
  overlayPinned.value = pinned
}

function handleRailEnter(section: SidebarSection) {
  if (ui.sidebarCollapsed) {
    showOverlay(section, false)
  }
}

function handleRailLeave() {
  scheduleOverlayClose()
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!ui.sidebarCollapsed || !overlayOpen.value) {
    return
  }
  const target = event.target
  if (target instanceof Node && sidebarEl.value?.contains(target)) {
    return
  }
  closeOverlay()
}

function isInHoverCorridor(x: number, y: number): boolean {
  const rail = sidebarEl.value?.querySelector('.rail') as HTMLElement | null
  if (!rail) return false
  const rect = rail.getBoundingClientRect()
  return x >= rect.left && x <= rect.right + 280 && y >= rect.top && y <= rect.bottom
}

function handleDocumentPointerMove(event: PointerEvent) {
  lastPointerX = event.clientX
  lastPointerY = event.clientY
  if (!ui.sidebarCollapsed || !overlayOpen.value || overlayPinned.value) {
    return
  }
  if (isInHoverCorridor(event.clientX, event.clientY)) {
    cancelOverlayClose()
  } else {
    scheduleOverlayClose()
  }
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && overlayOpen.value) {
    closeOverlay()
  }
}

function handleRailClick(section: SidebarSection) {
  // Review and settings are direct pages: never open or pin a content column.
  if (section === 'review' || section === 'settings') {
    closeOverlay()
    panelSection.value = section
    void router.push(`/${section}`)
    return
  }

  showOverlay(section, true)
  void router.push(section === 'workspace' ? '/workspace' : '/todo')
}

function runSectionAction() {
  if (panelSection.value === 'review' || panelSection.value === 'settings') {
    closeOverlay()
    void router.push(`/${panelSection.value}`)
    return
  }
  const target = panelSection.value === 'workspace' ? '/workspace' : '/todo'
  void router.push(target)
  if (ui.sidebarCollapsed) closeOverlay()
}

function toggleContentPanel() {
  if (ui.sidebarCollapsed) {
    ui.setSidebarCollapsed(false)
    panelSection.value = routeSection.value
  } else {
    ui.setSidebarCollapsed(true)
    closeOverlay()
  }
}

function startResize(event: PointerEvent) {
  if (ui.sidebarCollapsed) return
  event.preventDefault()
  const startX = event.clientX
  const startWidth = ui.sidebarWidth
  const move = (moveEvent: PointerEvent) => {
    ui.setSidebarWidth(startWidth + moveEvent.clientX - startX)
  }
  const stop = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop, { once: true })
}

function nudgeSidebar(delta: number) {
  ui.setSidebarWidth(ui.sidebarWidth + delta)
}

function openCreateMap() {
  mapDialogMode.value = 'create'
  editingMap.value = null
  mapTitleInput.value = ''
  mapDialogError.value = ''
  mapDialogOpen.value = true
}

function openRenameMap(map: TaskMap) {
  mapDialogMode.value = 'rename'
  editingMap.value = map
  mapTitleInput.value = map.title
  mapDialogError.value = ''
  mapDialogOpen.value = true
}

function openDeleteMap(map: TaskMap) {
  deletingMap.value = map
  deleteError.value = ''
  deleteDialogOpen.value = true
}

async function submitMapDialog() {
  const isCreate = mapDialogMode.value === 'create'
  if (isCreate && creatingMap.value) return

  const title = mapTitleInput.value.trim()
  if (!title) {
    mapDialogError.value = '请输入空间名称'
    return
  }
  if (title.length > 200) {
    mapDialogError.value = '空间名称不能超过 200 个字符'
    return
  }

  if (isCreate) creatingMap.value = true
  mapActionLoading.value = true
  mapDialogError.value = ''
  try {
    if (isCreate) {
      const created = await maps.create(title)
      if (!created) return
      mapDialogOpen.value = false
      mapTitleInput.value = ''
      if (route.name !== 'workspace') await router.push('/workspace')
      return
    }
    if (editingMap.value) await maps.rename(editingMap.value.id, title)
    mapDialogOpen.value = false
    mapTitleInput.value = ''
  } catch (error) {
    mapDialogError.value = error instanceof Error ? error.message : '保存任务空间失败'
  } finally {
    if (isCreate) creatingMap.value = false
    mapActionLoading.value = false
  }
}

async function confirmDeleteMap() {
  if (!deletingMap.value) return
  mapActionLoading.value = true
  deleteError.value = ''
  try {
    await maps.remove(deletingMap.value.id)
    await session.refreshActive()
    deleteDialogOpen.value = false
  } catch (error) {
    deleteError.value = error instanceof Error ? error.message : '删除任务空间失败'
  } finally {
    mapActionLoading.value = false
  }
}

function handleMapCommand(command: string, map: TaskMap) {
  if (command === 'rename') openRenameMap(map)
  else if (command === 'delete') openDeleteMap(map)
}

async function selectMap(map: TaskMap) {
  maps.select(map.id)
  if (route.name !== 'workspace') await router.push('/workspace')
  if (ui.sidebarCollapsed) closeOverlay()
}

async function handleSignOut() {
  try {
    await auth.signOut()
  } catch {
    // Local session is cleared even if the remote request fails.
  }
  await router.replace('/login')
}
</script>

<template>
  <aside
    ref="sidebarEl"
    class="sidebar"
    :class="{ collapsed: ui.sidebarCollapsed, 'overlay-mode': overlayMode }"
    data-testid="sidebar"
    @mouseleave="scheduleOverlayClose"
  >
    <nav class="rail" aria-label="主导航">
      <div class="rail-logo" aria-hidden="true">M</div>
      <div class="rail-nav">
        <button
          v-for="item in railItems"
          :key="item.section"
          class="rail-button"
          :class="{ active: panelSection === item.section }"
          type="button"
          :aria-label="item.label"
          :data-testid="`rail-${item.section}`"
          @mouseenter="handleRailEnter(item.section)"
          @mouseleave="handleRailLeave"
          @focus="handleRailEnter(item.section)"
          @click="handleRailClick(item.section)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>
          <span class="rail-tooltip">{{ item.label }}</span>
        </button>
      </div>
      <div v-if="hasContentColumn" class="rail-bottom">
        <button
          class="rail-button"
          type="button"
          data-testid="toggle-content-panel"
          :aria-label="ui.sidebarCollapsed ? '展开内容栏' : '收起内容栏'"
          :title="ui.sidebarCollapsed ? '展开内容栏' : '收起内容栏'"
          @click="toggleContentPanel"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 5h16v14H4zM9 5v14M14 9l-3 3 3 3" />
          </svg>
          <span class="rail-tooltip">{{ ui.sidebarCollapsed ? '展开内容栏' : '收起内容栏' }}</span>
        </button>
      </div>
    </nav>

    <section
      v-if="hasContentColumn && (!ui.sidebarCollapsed || overlayOpen)"
      class="sidebar-content"
      :class="{ floating: ui.sidebarCollapsed }"
      :style="{ width: `${ui.sidebarWidth}px` }"
      data-testid="sidebar-content"
      @mouseenter="cancelOverlayClose"
    >
      <header class="content-header">
        <div>
          <h2>{{ sectionMeta.title }}</h2>
          <p>{{ sectionMeta.description }}</p>
        </div>
        <button
          class="content-close"
          type="button"
          :aria-label="ui.sidebarCollapsed ? '关闭内容栏' : '收起内容栏'"
          @click="toggleContentPanel"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
      </header>

      <div v-if="panelSection === 'workspace'" class="workspace-content">
        <div class="map-heading">
          <span>任务空间</span>
          <button class="add-map" type="button" aria-label="新建空间" @click="openCreateMap">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            新建
          </button>
        </div>

        <div class="active-map-list">
          <p v-if="mapLoadError" class="map-message error">{{ mapLoadError }}</p>
          <p v-else-if="maps.loading && maps.activeMaps.length === 0" class="map-message">加载中…</p>
          <p v-else-if="maps.activeMaps.length === 0" class="map-message">还没有任务空间</p>

          <div
            v-for="map in maps.activeMaps"
            :key="map.id"
            class="map-row"
            :class="{ active: maps.currentId === map.id }"
          >
            <button class="map-select" type="button" :aria-label="map.title" @click="selectMap(map)">
              <span class="map-dot">{{ map.title.slice(0, 1).toUpperCase() }}</span>
              <span class="map-name" :title="map.title">{{ map.title }}</span>
            </button>
            <el-dropdown trigger="click" @command="(command: string) => handleMapCommand(command, map)">
              <button class="map-more" type="button" :aria-label="`${map.title} 操作`">···</button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="rename">重命名</el-dropdown-item>
                  <el-dropdown-item command="delete">删除</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </div>

        <section class="completed-maps">
          <button
            class="completed-heading"
            type="button"
            data-testid="completed-maps-toggle"
            :aria-expanded="completedMapsOpen"
            @click="completedMapsOpen = !completedMapsOpen"
          >
            <span>已完成</span>
            <span class="completed-count" data-testid="completed-maps-count">{{ maps.completedMaps.length }}</span>
            <svg viewBox="0 0 24 24" :class="{ open: completedMapsOpen }" aria-hidden="true">
              <path d="m8 10 4 4 4-4" />
            </svg>
          </button>
          <div v-if="completedMapsOpen" class="completed-list" data-testid="completed-maps-list">
            <p v-if="maps.completedMaps.length === 0" class="completed-empty">暂无已完成空间</p>
            <div
              v-for="map in maps.completedMaps"
              :key="map.id"
              class="map-row completed-row"
              :class="{ active: maps.currentId === map.id }"
            >
              <button class="map-select" type="button" :aria-label="map.title" @click="selectMap(map)">
                <span class="map-dot">{{ map.title.slice(0, 1).toUpperCase() }}</span>
                <span class="map-name" :title="map.title">{{ map.title }}</span>
              </button>
              <el-dropdown trigger="click" @command="(command: string) => handleMapCommand(command, map)">
                <button class="map-more" type="button" :aria-label="`${map.title} 操作`">···</button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item command="rename">重命名</el-dropdown-item>
                    <el-dropdown-item command="delete">删除</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
          </div>
        </section>
      </div>

      <TodoList v-else-if="panelSection === 'todo'" />

      <div v-else class="section-panel">
        <p>{{ sectionMeta.description }}</p>
        <el-button type="primary" @click="runSectionAction">{{ sectionMeta.action }}</el-button>
      </div>

      <footer class="account-footer">
        <span class="account-avatar">{{ auth.user?.email?.slice(0, 1).toUpperCase() ?? '?' }}</span>
        <span class="account-copy">
          <span class="account-caption">当前账号</span>
          <span class="account-email" data-testid="sidebar-user-email">{{ auth.user?.email ?? '未登录' }}</span>
        </span>
        <button class="sign-out" type="button" aria-label="退出登录" @click="handleSignOut">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 5H5v14h5M14 8l4 4-4 4M8 12h10" /></svg>
        </button>
      </footer>

      <div
        v-if="!ui.sidebarCollapsed"
        class="resize-handle"
        role="separator"
        aria-label="调整侧栏宽度"
        aria-orientation="vertical"
        tabindex="0"
        data-testid="sidebar-resize-handle"
        @pointerdown="startResize"
        @dblclick="ui.resetSidebarWidth"
        @keydown.left.prevent="nudgeSidebar(-8)"
        @keydown.right.prevent="nudgeSidebar(8)"
      ></div>
    </section>
  </aside>

  <el-dialog v-model="mapDialogOpen" :title="mapDialogMode === 'create' ? '新建任务空间' : '重命名任务空间'" width="420px">
    <el-alert v-if="mapDialogError" class="dialog-alert" type="error" :closable="false" :title="mapDialogError" />
    <el-form>
      <el-form-item label="空间名称">
        <el-input
          v-model="mapTitleInput"
          maxlength="200"
          show-word-limit
          placeholder="例如：工作"
          autofocus
          @keydown.enter.prevent="submitMapDialog"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="mapActionLoading" @click="mapDialogOpen = false">取消</el-button>
      <el-button
        type="primary"
        :disabled="mapActionLoading || creatingMap"
        :loading="mapDialogMode === 'create' ? creatingMap : mapActionLoading"
        @click="submitMapDialog"
      >
        {{ mapDialogMode === 'create' ? '创建' : '保存' }}
      </el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="deleteDialogOpen" title="删除任务空间" width="420px">
    <el-alert v-if="deleteError" class="dialog-alert" type="error" :closable="false" :title="deleteError" />
    <p class="delete-warning">删除后该任务空间及其全部任务、工作记录将永久删除，无法恢复。</p>
    <template #footer>
      <el-button :disabled="mapActionLoading" @click="deleteDialogOpen = false">取消</el-button>
      <el-button type="danger" :loading="mapActionLoading" @click="confirmDeleteMap">删除</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.sidebar {
  position: relative;
  z-index: 40;
  min-width: 0;
  height: 100vh;
  display: flex;
  overflow: visible;
  border-right: 1px solid var(--line, #e5e7eb);
  background: var(--surface, #fff);
  color: var(--ink, #1f2329);
}

.rail {
  width: 64px;
  flex: 0 0 64px;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  border-right: 1px solid var(--line, #e5e7eb);
  background: #fbfbfc;
}

.rail-logo {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  margin: 14px 0 12px;
  border-radius: 10px;
  color: #fff;
  background: var(--status-doing, #2d7ff9);
  font-size: 15px;
  font-weight: 750;
}

.rail-nav {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.rail-bottom {
  width: 100%;
  display: flex;
  justify-content: center;
  margin-top: auto;
  padding-bottom: 12px;
}

.rail-button {
  position: relative;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 9px;
  color: #6b7280;
  background: transparent;
  cursor: pointer;
  transition: color 150ms ease, background 150ms ease;
}

.rail-button:hover,
.rail-button:focus-visible {
  color: #1f2329;
  background: #eff1f4;
}

.rail-button.active {
  color: #1d4ed8;
  background: #edf3ff;
}

.rail-button svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.rail-tooltip {
  position: absolute;
  left: 50px;
  z-index: 80;
  padding: 5px 8px;
  border-radius: 6px;
  color: #fff;
  background: #1f2329;
  font-size: 11px;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transform: translateX(-4px);
  transition: opacity 150ms ease, transform 150ms ease;
}

.rail-button:hover .rail-tooltip,
.rail-button:focus-visible .rail-tooltip {
  opacity: 1;
  transform: translateX(0);
}

.sidebar-content {
  position: relative;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-right: 1px solid var(--line, #e5e7eb);
  background: var(--surface, #fff);
  box-shadow: 8px 0 30px rgba(16, 24, 40, 0.04);
  animation: panel-in 180ms ease-out;
}

/*
 * On the workspace, the content column floats above the canvas instead of
 * taking part in the layout flow. The permanent rail occupies its own 64px
 * grid column, so the overlay starts right after it and never changes the
 * canvas width.
 */
.sidebar.overlay-mode .sidebar-content {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 64px;
  z-index: 65;
  height: auto;
  box-shadow: 18px 0 50px rgba(16, 24, 40, 0.14);
}

.sidebar:not(.overlay-mode) .sidebar-content.floating {
  position: fixed;
  inset: 0 auto 0 64px;
  z-index: 65;
  height: auto;
  box-shadow: 18px 0 50px rgba(16, 24, 40, 0.14);
}

@keyframes panel-in {
  from {
    opacity: 0;
    transform: translateX(-6px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

.content-header {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 18px 12px 12px 16px;
  border-bottom: 1px solid var(--line, #e5e7eb);
}

.content-header h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.content-header p {
  margin: 4px 0 0;
  color: var(--muted, #6b7280);
  font-size: 11px;
  line-height: 1.45;
}

.content-close {
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: #6b7280;
  background: transparent;
  cursor: pointer;
}

.content-close:hover {
  background: #eff1f4;
}

.content-close svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.workspace-content {
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 12px 10px 0;
}

.map-heading {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 6px 8px;
  color: #6b7280;
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.08em;
}

.add-map {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  padding: 0 8px;
  border: 0;
  border-radius: 7px;
  color: #1d4ed8;
  background: #edf3ff;
  font-size: 10px;
  font-weight: 650;
  cursor: pointer;
}

.add-map:hover {
  background: #dfeafe;
}

.add-map svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.active-map-list {
  min-height: 0;
  flex: 1;
  overflow: auto;
}

.map-message {
  margin: 10px 6px;
  color: #9ca3af;
  font-size: 12px;
  line-height: 1.5;
}

.map-message.error {
  color: #b91c1c;
}

.map-row {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  min-height: 44px;
  margin-bottom: 2px;
  border-radius: 8px;
}

.map-row:hover,
.map-row.active {
  background: #f2f5f9;
}

.map-row.active {
  box-shadow: inset 2px 0 #2d7ff9;
}

.map-select {
  min-width: 0;
  min-height: 44px;
  flex: 1;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 4px 0 8px;
  border: 0;
  border-radius: 8px;
  color: #4b5563;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.map-row.active .map-select {
  color: #1d4ed8;
  font-weight: 650;
}

.map-dot {
  width: 22px;
  height: 22px;
  flex: 0 0 22px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  color: #6b7280;
  background: #eceff3;
  font-size: 10px;
  font-weight: 750;
}

.map-row.active .map-dot {
  color: #1d4ed8;
  background: #dfeafe;
}

.map-name {
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-more {
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: #9ca3af;
  background: transparent;
  font-size: 13px;
  opacity: 0;
  cursor: pointer;
}

.map-row:hover .map-more,
.map-row.active .map-more,
.map-more:focus-visible {
  opacity: 1;
}

.map-more:hover {
  color: #374151;
  background: #e5e9ef;
}

.completed-maps {
  flex: 0 0 auto;
  margin-top: 6px;
  border-top: 1px solid var(--line, #e5e7eb);
}

.completed-heading {
  width: 100%;
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px;
  border: 0;
  color: #6b7280;
  background: transparent;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  cursor: pointer;
}

.completed-heading:hover {
  background: #f7f8fa;
}

.completed-heading svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 150ms ease;
}

.completed-heading svg.open {
  transform: rotate(180deg);
}

.completed-count {
  padding: 1px 5px;
  border-radius: 999px;
  color: #6b7280;
  background: #eef0f3;
  font-size: 9px;
}

.completed-list {
  max-height: min(38vh, 320px);
  overflow: auto;
  padding-bottom: 6px;
}

.completed-empty {
  margin: 4px 6px 8px;
  color: #9ca3af;
  font-size: 11px;
}

.completed-row .map-dot {
  color: #15803d;
  background: #e7f7ee;
}

.section-panel {
  flex: 1;
  padding: 20px 16px;
}

.section-panel p {
  margin: 0 0 14px;
  color: #6b7280;
  font-size: 12px;
  line-height: 1.6;
}

.account-footer {
  flex: 0 0 auto;
  min-height: 58px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 12px;
  border-top: 1px solid var(--line, #e5e7eb);
}

.account-avatar {
  width: 30px;
  height: 30px;
  flex: 0 0 30px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: #1d4ed8;
  background: #dfeafe;
  font-size: 11px;
  font-weight: 750;
}

.account-copy {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.account-caption {
  color: #9ca3af;
  font-size: 9px;
}

.account-email {
  overflow: hidden;
  color: #4b5563;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sign-out {
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: #6b7280;
  background: transparent;
  cursor: pointer;
}

.sign-out:hover {
  color: #b91c1c;
  background: #fef2f2;
}

.sign-out svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.resize-handle {
  position: absolute;
  top: 0;
  right: -3px;
  bottom: 0;
  z-index: 8;
  width: 6px;
  cursor: col-resize;
  touch-action: none;
}

.resize-handle:hover,
.resize-handle:focus-visible {
  background: #c7d6ee;
}

.dialog-alert {
  margin-bottom: 16px;
}

.delete-warning {
  margin: 0;
  color: #4b5563;
  font-size: 14px;
  line-height: 1.65;
}

:deep(button:focus-visible),
button:focus-visible {
  outline: 2px solid #2d7ff9;
  outline-offset: 2px;
}

@media (max-width: 899px) {
  .sidebar:not(.overlay-mode) .sidebar-content {
    position: fixed;
    inset: 0 auto 0 64px;
    z-index: 65;
    height: auto;
    box-shadow: 18px 0 50px rgba(16, 24, 40, 0.14);
  }

  .rail-tooltip {
    display: none;
  }
}
</style>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'

import { useAuthStore } from '@/stores/auth'
import { useMapsStore } from '@/stores/maps'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import type { TaskMap } from '@/types/domain'

const auth = useAuthStore()
const maps = useMapsStore()
const session = useSessionStore()
const ui = useUiStore()
const route = useRoute()
const router = useRouter()
const quickCaptureOpen = ref(false)

const mapDialogOpen = ref(false)
const mapDialogMode = ref<'create' | 'rename'>('create')
const mapTitleInput = ref('')
const editingMap = ref<TaskMap | null>(null)
const mapDialogError = ref('')
const mapActionLoading = ref(false)
const creatingMap = ref(false)
const mapLoadError = ref('')
const completedMapsOpen = ref(false)

const deleteDialogOpen = ref(false)
const deletingMap = ref<TaskMap | null>(null)
const deleteError = ref('')

defineOptions({ name: 'AppSidebar' })

const navigation = [
  {
    label: '收件箱',
    to: '/inbox',
    icon: 'M4 5h16v14H4zM4 14h5l2 3h2l2-3h5',
  },
  {
    label: '每日复盘',
    to: '/review',
    icon: 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2',
  },
  {
    label: '设置',
    to: '/settings',
    icon: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM19.4 15a1.7 1.7 0 0 0 .34 1.86l.06.06-2.12 2.12-.06-.06a1.7 1.7 0 0 0-1.86-.34 1.7 1.7 0 0 0-1.03 1.56V20h-3v-.09A1.7 1.7 0 0 0 10.68 18a1.7 1.7 0 0 0-1.86.34l-.06.06-2.12-2.12.06-.06A1.7 1.7 0 0 0 7.04 15a1.7 1.7 0 0 0-1.56-1.03H5v-3h.09A1.7 1.7 0 0 0 6.68 9.9a1.7 1.7 0 0 0-.34-1.86l-.06-.06 2.12-2.12.06.06A1.7 1.7 0 0 0 10.32 6.2a1.7 1.7 0 0 0 1.03-1.56V4h3v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.86-.34l.06-.06 2.12 2.12-.06.06a1.7 1.7 0 0 0-.34 1.86 1.7 1.7 0 0 0 1.56 1.03H20v3h-.09A1.7 1.7 0 0 0 19.4 15z',
  },
]

const mapDialogTitle = computed(() =>
  mapDialogMode.value === 'create' ? '新建任务空间' : '重命名任务空间',
)

onMounted(async () => {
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
  if (isCreate && creatingMap.value) {
    return
  }

  const title = mapTitleInput.value.trim()
  if (!title) {
    mapDialogError.value = '请输入空间名称'
    return
  }
  if (title.length > 200) {
    mapDialogError.value = '空间名称不能超过 200 个字符'
    return
  }

  if (isCreate) {
    creatingMap.value = true
  }
  mapActionLoading.value = true
  mapDialogError.value = ''

  try {
    if (isCreate) {
      const created = await maps.create(title)
      if (!created) {
        return
      }
      mapDialogOpen.value = false
      mapTitleInput.value = ''
      if (route.name !== 'workspace') {
        await router.push('/workspace')
      }
      return
    }

    if (editingMap.value) {
      await maps.rename(editingMap.value.id, title)
    }
    mapDialogOpen.value = false
    mapTitleInput.value = ''
  } catch (error) {
    mapDialogError.value = error instanceof Error ? error.message : '保存任务空间失败'
  } finally {
    if (isCreate) {
      creatingMap.value = false
    }
    mapActionLoading.value = false
  }
}

async function confirmDeleteMap() {
  if (!deletingMap.value) {
    return
  }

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
  if (command === 'rename') {
    openRenameMap(map)
  } else if (command === 'delete') {
    openDeleteMap(map)
  }
}

async function selectMap(map: TaskMap) {
  maps.select(map.id)
  if (route.name !== 'workspace') {
    await router.push('/workspace')
  }
}

async function handleSignOut() {
  try {
    await auth.signOut()
  } catch {
    // signOut clears the local session even when the remote request fails.
  }
  await router.replace('/login')
}
</script>

<template>
  <aside class="sidebar" :class="{ collapsed: ui.sidebarCollapsed }" data-testid="sidebar">
    <div class="sidebar-brand">
      <span class="brand-mark">M</span>
      <span class="brand-copy">MindMap</span>
    </div>

    <section class="map-section" aria-label="任务空间列表">
      <div class="map-heading">
        <span>任务空间</span>
        <button class="add-map" type="button" aria-label="新建空间" @click="openCreateMap">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          新建
        </button>
      </div>

      <div class="map-list">
        <p v-if="mapLoadError" class="map-message error">{{ mapLoadError }}</p>
        <p v-else-if="maps.loading && maps.activeMaps.length === 0" class="map-message">加载中…</p>
        <p v-else-if="maps.activeMaps.length === 0" class="map-message">还没有任务空间</p>

        <div
          v-for="map in maps.activeMaps"
          :key="map.id"
          class="map-row"
          :class="{ active: maps.currentId === map.id }"
        >
          <button
            class="map-select"
            type="button"
            :aria-label="map.title"
            @click="selectMap(map)"
          >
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

        <section class="completed-maps">
          <button
            class="completed-heading"
            type="button"
            data-testid="completed-maps-toggle"
            :aria-expanded="completedMapsOpen"
            @click="completedMapsOpen = !completedMapsOpen"
          >
            <span>已完成</span>
            <span class="completed-count" data-testid="completed-maps-count">
              {{ maps.completedMaps.length }}
            </span>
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
              <button
                class="map-select"
                type="button"
                :aria-label="map.title"
                @click="selectMap(map)"
              >
                <span class="map-dot">{{ map.title.slice(0, 1).toUpperCase() }}</span>
                <span class="map-name" :title="map.title">{{ map.title }}</span>
              </button>

              <el-dropdown
                trigger="click"
                @command="(command: string) => handleMapCommand(command, map)"
              >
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
    </section>

    <nav class="sidebar-nav" aria-label="主导航">
      <button
        class="nav-item quick-capture"
        type="button"
        title="快速收集"
        aria-label="快速收集"
        @click="quickCaptureOpen = true"
      >
        <span class="nav-icon">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M13 2 4 14h6l-1 8 9-12h-6z" />
          </svg>
        </span>
        <span class="nav-label">快速收集</span>
        <span class="nav-badge">P5</span>
      </button>

      <RouterLink
        v-for="item in navigation"
        :key="item.to"
        :to="item.to"
        class="nav-item"
        :title="item.label"
        :aria-label="item.label"
      >
        <span class="nav-icon">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path :d="item.icon" />
          </svg>
        </span>
        <span class="nav-label">{{ item.label }}</span>
      </RouterLink>
    </nav>

    <div class="sidebar-footer">
      <div class="account">
        <span class="account-avatar">{{ auth.user?.email?.slice(0, 1).toUpperCase() ?? '?' }}</span>
        <span class="account-copy">
          <span class="account-caption">当前账号</span>
          <span class="account-email" data-testid="sidebar-user-email">
            {{ auth.user?.email ?? '未登录' }}
          </span>
        </span>
      </div>

      <button class="sign-out" type="button" aria-label="退出登录" @click="handleSignOut">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M10 5H5v14h5M14 8l4 4-4 4M8 12h10" />
        </svg>
        <span>退出登录</span>
      </button>
    </div>
  </aside>

  <el-dialog v-model="quickCaptureOpen" title="快速收集" width="420px">
    <p class="dialog-placeholder">快速收集将在 P5 实现。</p>
    <template #footer>
      <el-button type="primary" @click="quickCaptureOpen = false">知道了</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="mapDialogOpen" :title="mapDialogTitle" width="420px">
    <el-alert
      v-if="mapDialogError"
      class="dialog-alert"
      type="error"
      :closable="false"
      :title="mapDialogError"
    />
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
    <p class="delete-warning">
      删除后该任务空间及其全部任务、工作记录将永久删除，无法恢复。
    </p>
    <template #footer>
      <el-button :disabled="mapActionLoading" @click="deleteDialogOpen = false">取消</el-button>
      <el-button
        type="danger"
        :loading="mapActionLoading"
        @click="confirmDeleteMap"
      >
        删除
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.sidebar {
  position: relative;
  z-index: 25;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-right: 1px solid #e7ebf0;
  background: #fff;
  transition: width 180ms ease;
}

.sidebar-brand {
  height: 64px;
  flex: 0 0 64px;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 0 18px;
  border-bottom: 1px solid #f0f3f7;
  white-space: nowrap;
}

.brand-mark {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  color: #fff;
  font-size: 16px;
  font-weight: 750;
  background: linear-gradient(145deg, #2563eb, #0ea5e9);
  box-shadow: 0 8px 18px rgba(37, 99, 235, 0.22);
}

.brand-copy {
  color: #0f172a;
  font-size: 18px;
  font-weight: 720;
  letter-spacing: -0.03em;
}

.map-section {
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 16px 12px 8px;
  border-bottom: 1px solid #f0f3f7;
}

.map-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 6px 11px;
  color: #94a3b8;
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.1em;
}

.add-map {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px 7px;
  border: 0;
  border-radius: 6px;
  color: #2563eb;
  background: #eff6ff;
  font-size: 10px;
  font-weight: 650;
  cursor: pointer;
}

.add-map:hover {
  background: #dbeafe;
}

.add-map svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.map-list {
  min-height: 0;
  flex: 1;
  overflow: auto;
}

.map-message {
  margin: 8px 6px;
  color: #94a3b8;
  font-size: 12px;
  line-height: 1.5;
}

.map-message.error {
  color: #b91c1c;
}

.completed-maps {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid #f0f3f7;
}

.completed-heading {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 6px;
  border: 0;
  border-radius: 7px;
  color: #64748b;
  background: transparent;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-align: left;
  cursor: pointer;
}

.completed-heading:hover {
  background: #f8fafc;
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
  color: #94a3b8;
  background: #f1f5f9;
  font-size: 9px;
}

.completed-list {
  padding-top: 3px;
}

.completed-empty {
  margin: 4px 6px 6px;
  color: #94a3b8;
  font-size: 11px;
}

.completed-row .map-dot {
  color: #15803d;
  background: #dcfce7;
}

.map-row {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  margin-bottom: 2px;
  border-radius: 8px;
}

.map-row:hover,
.map-row.active {
  background: #f3f7ff;
}

.map-row.active {
  box-shadow: inset 2px 0 #2563eb;
}

.map-select {
  min-width: 0;
  flex: 1;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 4px 8px 9px;
  border: 0;
  border-radius: 8px;
  color: #475569;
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
  color: #64748b;
  background: #eef2f7;
  font-size: 10px;
  font-weight: 750;
}

.map-row.active .map-dot {
  color: #1d4ed8;
  background: #dbeafe;
}

.map-name {
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-more {
  width: 25px;
  height: 28px;
  flex: 0 0 25px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  color: #94a3b8;
  background: transparent;
  font-size: 13px;
  line-height: 1;
  opacity: 0;
  cursor: pointer;
}

.map-row:hover .map-more,
.map-row.active .map-more,
.map-more:focus-visible {
  opacity: 1;
}

.map-more:hover {
  color: #334155;
  background: #e8eef7;
}

.sidebar-nav {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px 14px;
}

.nav-item {
  width: 100%;
  height: 38px;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 0 12px;
  border: 0;
  border-radius: 9px;
  color: #64748b;
  background: transparent;
  font-size: 13px;
  font-weight: 520;
  text-align: left;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}

.nav-item:hover {
  color: #1e40af;
  background: #f3f7ff;
}

.nav-item.router-link-active {
  color: #1d4ed8;
  background: #eff6ff;
  font-weight: 650;
}

.nav-icon {
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
  display: grid;
  place-items: center;
}

.nav-icon svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.nav-badge {
  margin-left: auto;
  padding: 1px 5px;
  border-radius: 4px;
  color: #64748b;
  background: #f1f5f9;
  font-size: 9px;
  font-weight: 700;
}

.sidebar-footer {
  flex: 0 0 auto;
  padding: 14px 12px 16px;
  border-top: 1px solid #f0f3f7;
}

.account {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 4px 6px 12px;
}

.account-avatar {
  width: 30px;
  height: 30px;
  flex: 0 0 30px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: #1e40af;
  background: #dbeafe;
  font-size: 12px;
  font-weight: 750;
}

.account-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.account-caption {
  color: #94a3b8;
  font-size: 10px;
}

.account-email {
  overflow: hidden;
  color: #334155;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sign-out {
  width: 100%;
  height: 36px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 11px;
  border: 0;
  border-radius: 8px;
  color: #64748b;
  background: transparent;
  font-size: 12px;
  cursor: pointer;
}

.sign-out:hover {
  color: #b91c1c;
  background: #fef2f2;
}

.sign-out svg {
  width: 17px;
  height: 17px;
  flex: 0 0 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.dialog-placeholder,
.delete-warning {
  margin: 0;
  color: #475569;
  font-size: 14px;
  line-height: 1.65;
}

.dialog-alert {
  margin-bottom: 16px;
}

.collapsed .brand-copy,
.collapsed .nav-label,
.collapsed .nav-badge,
.collapsed .account-copy,
.collapsed .sign-out span {
  display: none;
}

.collapsed .map-section {
  display: none;
}

.collapsed .sidebar-brand {
  justify-content: center;
  padding: 0;
}

.collapsed .sidebar-nav {
  align-items: center;
  padding-inline: 10px;
}

.collapsed .nav-item {
  width: 44px;
  justify-content: center;
  padding: 0;
}

.collapsed .sidebar-footer {
  padding-inline: 10px;
}

.collapsed .account {
  justify-content: center;
  padding-inline: 0;
}

.collapsed .sign-out {
  justify-content: center;
  padding: 0;
}

@media (max-width: 899px) {
  .sidebar {
    position: fixed;
    inset: 0 auto 0 0;
    width: 248px;
    box-shadow: 18px 0 50px rgba(15, 23, 42, 0.16);
    transform: translateX(0);
    transition: transform 180ms ease;
  }

  .sidebar.collapsed {
    transform: translateX(-100%);
  }

  .collapsed .brand-copy,
  .collapsed .nav-label,
  .collapsed .nav-badge,
  .collapsed .account-copy,
  .collapsed .sign-out span {
    display: initial;
  }

  .collapsed .map-section {
    display: flex;
  }

  .collapsed .sidebar-brand {
    justify-content: flex-start;
    padding: 0 18px;
  }

  .collapsed .sidebar-nav {
    align-items: stretch;
    padding-inline: 12px;
  }

  .collapsed .nav-item {
    width: 100%;
    justify-content: flex-start;
    padding: 0 12px;
  }

  .collapsed .sidebar-footer {
    padding-inline: 12px;
  }

  .collapsed .account {
    justify-content: flex-start;
    padding-inline: 6px;
  }

  .collapsed .sign-out {
    justify-content: flex-start;
    padding: 0 11px;
  }
}
</style>
